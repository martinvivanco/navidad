"""
Emulador MÍNIMO de la API de Supabase para pruebas locales (no es Supabase).

Implementa solo lo que usan la app y el laboratorio, ejecutando cada
petición en un PostgreSQL local (preparado con database/tests/local/
supabase_mock.sql + las migraciones) con el rol y el JWT de quien la hace,
para que RLS, privilegios y políticas de Storage se apliquen de verdad:

  /auth/v1/token?grant_type=password   inicio de sesión (bcrypt de auth.users)
  /auth/v1/user, /auth/v1/logout
  /rest/v1/rpc/<fn>                    RPC (esquema por Content-Profile)
  /rest/v1/<tabla>                     GET/POST/PATCH/DELETE con filtros eq. y select=
  /storage/v1/object/...               subir, descargar, borrar, firmar, listar

Realtime (WebSocket) no está emulado.

Uso: DATABASE_URL=postgresql://postgres@/t4?host=/tmp&port=5544 python3 supabase_api_emulator.py 54321
Requiere: pip install "psycopg[binary]" pyjwt
"""
import json
import os
import re
import sys
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, unquote

import jwt
import psycopg
from psycopg import sql

DSN = os.environ.get("DATABASE_URL", "postgresql://postgres@/t4?host=/tmp&port=5544")
SECRET = "emulador-local-de-pruebas-no-es-un-secreto"
EXPOSED_SCHEMAS = {"public", "graphql_public"}
BLOBS = {}


def make_jwt(user_id):
    now = int(time.time())
    return jwt.encode({"sub": user_id, "role": "authenticated", "aud": "authenticated",
                       "exp": now + 3600, "iat": now}, SECRET, algorithm="HS256")


def claims_from(headers):
    auth = headers.get("Authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else ""
    try:
        return jwt.decode(token, SECRET, algorithms=["HS256"], audience="authenticated")
    except Exception:
        return {"role": "anon"}


def run_as(claims, statement, params=()):
    """Ejecuta una sentencia con el rol y los claims de la petición."""
    role = "authenticated" if claims.get("role") == "authenticated" else "anon"
    with psycopg.connect(DSN, autocommit=False) as conn:
        with conn.cursor() as cur:
            cur.execute(sql.SQL("set local role {}").format(sql.Identifier(role)))
            cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
            cur.execute(statement, params)
            rows = cur.fetchall() if cur.description else []
        conn.commit()
    return rows


def pg_error(exc):
    diag = getattr(exc, "diag", None)
    code = getattr(exc, "sqlstate", None) or "XX000"
    return {"code": code, "message": diag.message_primary if diag else str(exc),
            "details": diag.message_detail if diag else None, "hint": diag.message_hint if diag else None}


def function_args(schema, name):
    """Devuelve ({argumento: tipo}, devuelve_void)."""
    with psycopg.connect(DSN) as conn:
        rows = conn.execute(
            """select p.proargnames, array(select format_type(t, null) from unnest(p.proargtypes) t),
                      p.prorettype = 'void'::regtype
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = %s and p.proname = %s""", (schema, name)).fetchall()
    if not rows:
        return None
    names, types, returns_void = rows[0]
    return dict(zip(names or [], types)), returns_void


def extract_file(raw, content_type):
    """Devuelve los bytes del archivo de un cuerpo multipart (o el cuerpo tal cual)."""
    match = re.search(r"boundary=([^;]+)", content_type or "")
    if not match:
        return raw
    boundary = b"--" + match.group(1).strip('"').encode()
    for part in raw.split(boundary):
        head, sep, body = part.partition(b"\r\n\r\n")
        if sep and b"Content-Type: image/" in head:
            return body.rstrip(b"\r\n-")
    return raw


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def send(self, status, body=None, content_type="application/json"):
        payload = b"" if body is None else (body if isinstance(body, bytes) else json.dumps(body, default=str).encode())
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(payload)

    def body(self):
        length = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(length) if length else b""

    def do_OPTIONS(self):
        self.send_response(204)
        for k, v in {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*",
                     "Access-Control-Allow-Methods": "*", "Content-Length": "0"}.items():
            self.send_header(k, v)
        self.end_headers()

    def do_GET(self): self.route("GET")
    def do_POST(self): self.route("POST")
    def do_PATCH(self): self.route("PATCH")
    def do_DELETE(self): self.route("DELETE")
    def do_PUT(self): self.route("PUT")

    def route(self, method):
        url = urlparse(self.path)
        path, query = url.path, parse_qs(url.query)
        raw = self.body()
        try:
            if path == "/auth/v1/token":
                return self.auth_token(raw)
            if path == "/auth/v1/user":
                return self.auth_user()
            if path == "/auth/v1/logout":
                return self.send(204)
            if path.startswith("/rest/v1/rpc/"):
                return self.rpc(path[len("/rest/v1/rpc/"):], raw)
            if path.startswith("/rest/v1/"):
                return self.table(method, path[len("/rest/v1/"):], query, raw)
            if path.startswith("/storage/v1/"):
                return self.storage(method, path[len("/storage/v1/"):], raw)
            return self.send(404, {"message": f"no emulado: {path}"})
        except psycopg.Error as exc:
            err = pg_error(exc)
            status = 403 if err["code"] == "42501" else 400
            if err["code"] == "42501" and claims_from(self.headers).get("role") == "anon":
                status = 401
            return self.send(status, err)

    # --- Auth -----------------------------------------------------------
    def auth_token(self, raw):
        data = json.loads(raw or b"{}")
        with psycopg.connect(DSN) as conn:
            row = conn.execute(
                """select id::text, email from auth.users
                   where lower(email) = lower(%s) and encrypted_password is not null
                     and encrypted_password = extensions.crypt(%s, encrypted_password)""",
                (data.get("email", ""), data.get("password", ""))).fetchone()
        if not row:
            return self.send(400, {"code": 400, "error_code": "invalid_credentials", "msg": "Invalid login credentials"})
        uid, email = row
        return self.send(200, {"access_token": make_jwt(uid), "token_type": "bearer", "expires_in": 3600,
                               "expires_at": int(time.time()) + 3600, "refresh_token": "rt-" + uid,
                               "user": {"id": uid, "email": email, "aud": "authenticated", "role": "authenticated",
                                        "app_metadata": {}, "user_metadata": {}}})

    def auth_user(self):
        claims = claims_from(self.headers)
        if claims.get("role") != "authenticated":
            return self.send(401, {"code": 401, "error_code": "bad_jwt", "msg": "invalid JWT"})
        return self.send(200, {"id": claims["sub"], "aud": "authenticated", "role": "authenticated",
                               "app_metadata": {}, "user_metadata": {}})

    # --- REST -----------------------------------------------------------
    def rpc(self, name, raw):
        schema = self.headers.get("Content-Profile") or self.headers.get("Accept-Profile") or "public"
        if schema not in EXPOSED_SCHEMAS:
            return self.send(406, {"code": "PGRST106", "message": "Invalid schema: " + schema})
        args = json.loads(raw or b"{}")
        found = function_args(schema, name)
        if found is None:
            return self.send(404, {"code": "PGRST202", "message": f"Could not find the function {schema}.{name}"})
        signature, returns_void = found
        parts, params = [], []
        for key, value in args.items():
            typ = signature.get(key, "text")
            parts.append(sql.SQL("{} => %s::" + typ).format(sql.Identifier(key)))
            params.append(json.dumps(value) if typ == "jsonb" and value is not None else value)
        call = sql.SQL("{}.{}({})").format(sql.Identifier(schema), sql.Identifier(name), sql.SQL(", ").join(parts))
        if returns_void:
            # Como PostgREST: las funciones void responden 204 sin cuerpo.
            run_as(claims_from(self.headers), sql.SQL("select ") + call, params)
            return self.send(204)
        rows = run_as(claims_from(self.headers), sql.SQL("select to_jsonb(") + call + sql.SQL(")"), params)
        return self.send(200, rows[0][0] if rows else None)

    def table(self, method, name, query, raw):
        claims = claims_from(self.headers)
        conditions, params = [], []
        order = ""
        for key, values in query.items():
            value = values[0]
            if key == "select" or key == "columns":
                continue
            if key == "order":
                col = value.split(".")[0]
                order = col
                continue
            if value.startswith("eq."):
                conditions.append(sql.SQL("{} = %s").format(sql.Identifier(key)))
                params.append(unquote(value[3:]))
        where = sql.SQL(" where ") + sql.SQL(" and ").join(conditions) if conditions else sql.SQL("")
        target = sql.Identifier("public", name)
        if method == "GET":
            cols = query.get("select", ["*"])[0]
            col_sql = sql.SQL("*") if cols == "*" else sql.SQL(", ").join(sql.Identifier(c.strip()) for c in cols.split(","))
            order_sql = sql.SQL(" order by {}").format(sql.Identifier(order)) if order else sql.SQL("")
            stmt = sql.SQL("select coalesce(json_agg(t), '[]'::json) from (select {} from {}{}{}) t").format(
                col_sql, target, where, order_sql)
            return self.send(200, run_as(claims, stmt, params)[0][0])
        if method == "POST":
            row = json.loads(raw or b"{}")
            cols = list(row.keys())
            stmt = sql.SQL("insert into {} ({}) values ({})").format(
                target, sql.SQL(", ").join(map(sql.Identifier, cols)), sql.SQL(", ").join(sql.Placeholder() * len(cols)))
            run_as(claims, stmt, list(row.values()))
            return self.send(201)
        if method == "PATCH":
            row = json.loads(raw or b"{}")
            sets = sql.SQL(", ").join(sql.SQL("{} = %s").format(sql.Identifier(k)) for k in row)
            run_as(claims, sql.SQL("update {} set {}{}").format(target, sets, where), list(row.values()) + params)
            return self.send(204)
        if method == "DELETE":
            run_as(claims, sql.SQL("delete from {}{}").format(target, where), params)
            return self.send(204)
        return self.send(405, {"message": "método no emulado"})

    # --- Storage --------------------------------------------------------
    def storage(self, method, path, raw):
        claims = claims_from(self.headers)
        denied = {"statusCode": "403", "error": "Unauthorized", "message": "new row violates row-level security policy"}
        not_found = {"statusCode": "404", "error": "not_found", "message": "Object not found"}

        m = re.match(r"object/list/([^/]+)$", path)
        if m and method == "POST":
            rows = run_as(claims, "select name from storage.objects where bucket_id = %s", (m.group(1),))
            return self.send(200, [{"name": r[0]} for r in rows])

        m = re.match(r"object/sign/([^/]+)/(.+)$", path)
        if m and method == "GET":
            data, mime = BLOBS.get((m.group(1), unquote(m.group(2))), (b"", "application/octet-stream"))
            return self.send(200 if data else 404, data, mime)
        if m and method == "POST":
            rows = run_as(claims, "select 1 from storage.objects where bucket_id = %s and name = %s", (m.group(1), unquote(m.group(2))))
            return self.send(200, {"signedURL": f"/object/sign/{m.group(1)}/{m.group(2)}?token=x"}) if rows else self.send(400, not_found)

        m = re.match(r"object/([^/]+)$", path)
        if m and method == "DELETE":
            names = json.loads(raw or b"{}").get("prefixes", [])
            rows = run_as(claims, "delete from storage.objects where bucket_id = %s and name = any(%s) returning name", (m.group(1), names))
            return self.send(200, [{"name": r[0]} for r in rows])

        m = re.match(r"object/(?:authenticated/)?([^/]+)/(.+)$", path)
        if m and method == "GET":
            bucket, name = m.group(1), unquote(m.group(2))
            rows = run_as(claims, "select 1 from storage.objects where bucket_id = %s and name = %s", (bucket, name))
            if not rows:
                return self.send(400, not_found)
            data, mime = BLOBS.get((bucket, name), (b"", "application/octet-stream"))
            return self.send(200, data, mime)
        if m and method in ("POST", "PUT"):
            bucket, name = m.group(1), unquote(m.group(2))
            ctype = self.headers.get("Content-Type", "")
            mime_match = re.search(rb"Content-Type: ([^\r\n]+)", raw)
            mime = mime_match.group(1).decode() if mime_match else ctype
            with psycopg.connect(DSN) as conn:
                b = conn.execute("select file_size_limit, allowed_mime_types from storage.buckets where id = %s", (bucket,)).fetchone()
            if b and b[1] and mime not in b[1]:
                return self.send(400, {"statusCode": "415", "error": "invalid_mime_type", "message": f"mime type {mime} is not supported"})
            upsert = self.headers.get("x-upsert") == "true"
            stmt = "insert into storage.objects (bucket_id, name, owner_id, metadata) values (%s, %s, %s, %s)"
            if upsert:
                stmt += " on conflict (bucket_id, name) do update set updated_at = now()"
            try:
                run_as(claims, stmt, (bucket, name, claims.get("sub"), json.dumps({"mimetype": mime})))
            except psycopg.errors.UniqueViolation:
                return self.send(400, {"statusCode": "409", "error": "Duplicate", "message": "The resource already exists"})
            except psycopg.Error:
                return self.send(400, denied)
            BLOBS[(bucket, name)] = (extract_file(raw, ctype), mime)
            return self.send(200, {"Key": f"{bucket}/{name}", "Id": str(uuid.uuid4())})
        return self.send(404, {"message": f"storage no emulado: {method} {path}"})


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 54321
    print(f"Emulador en http://localhost:{port} → {DSN}")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
