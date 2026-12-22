// Отправка push-уведомлений через Firebase Cloud Messaging (HTTP v1).
//
// Ключ сервисного аккаунта Firebase лежит файлом на сервере, вне репозитория: /opt/zakup/firebase-key.json
// (другой путь — переменная окружения ZAKUP_FIREBASE_KEY). Нет файла — push выключены, всё остальное работает.
//
// Порядок: уведомление → строка в push_queue → kick() будит отправку отдельным запросом к самому серверу, чтобы
// магазин и поставщик не ждали ответа Google. Если разбудить не вышло, очередь раз в минуту разбирает cron.

const MAX_ATTEMPTS = 5;
const MAX_AGE_MIN = 60; // старше часа — уже не новость, не шлём

function keyPath() {
  return $os.getenv("ZAKUP_FIREBASE_KEY") || "/opt/zakup/firebase-key.json";
}

function enabled() {
  try { $os.stat(keyPath()); return true; } catch (_) { return false; }
}

// Base64url для ASCII-строк (в JS-движке PocketBase нет btoa)
function b64url(s) {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let out = "";
  for (let i = 0; i < s.length; i += 3) {
    const a = s.charCodeAt(i), b = s.charCodeAt(i + 1), c = s.charCodeAt(i + 2);
    out += abc[a >> 2] + abc[((a & 3) << 4) | ((b || 0) >> 4)];
    if (i + 1 < s.length) out += abc[((b & 15) << 2) | ((c || 0) >> 6)];
    if (i + 2 < s.length) out += abc[c & 63];
  }
  return out;
}

// Подпись RS256: PocketBase в хуках умеет только HS256, поэтому подписывает openssl.
function sign(text, privateKey) {
  const dir = $filepath.join($os.tempDir(), "zakup-push-" + $security.randomString(20));
  $os.mkdirAll(dir, 0o700);
  try {
    $os.writeFile($filepath.join(dir, "key.pem"), privateKey, 0o600);
    $os.writeFile($filepath.join(dir, "in.txt"), text, 0o600);
    const cmd = $os.cmd("sh", "-c", 'openssl dgst -sha256 -sign "$1/key.pem" "$1/in.txt" | openssl base64 -A', "sh", dir);
    const sig = toString(cmd.output()).trim();
    if (!sig) throw new Error("openssl не подписал запрос");
    return sig.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  } finally {
    $os.removeAll(dir);
  }
}

// Временный пропуск Google (на час); хранится в памяти сервера.
function accessToken(app, key) {
  const now = Math.floor(Date.now() / 1000);
  const saved = app.store().get("push-token");
  if (saved) {
    const s = JSON.parse(saved);
    if (s.exp > now + 60) return s.token;
  }
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({
    iss: key.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: key.token_uri,
    iat: now,
    exp: now + 3600,
  }));
  const jwt = head + "." + body + "." + sign(head + "." + body, key.private_key);
  const r = $http.send({
    url: key.token_uri,
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + jwt,
    timeout: 15,
  });
  if (r.statusCode !== 200 || !r.json || !r.json.access_token) {
    throw new Error("Google не выдал пропуск, ответ " + r.statusCode);
  }
  app.store().set("push-token", JSON.stringify({ token: r.json.access_token, exp: now + Number(r.json.expires_in || 3600) }));
  return r.json.access_token;
}

// Поставить в очередь. to: { company, user } — как у уведомления: user пустой → аккаунт компании (не доставщики).
function enqueue(app, to, text, order) {
  if (!enabled()) return;
  const r = new Record(app.findCollectionByNameOrId("push_queue"));
  r.load({ company: to.company || "", user: to.user || "", text: String(text).slice(0, 1000), order: order || "", attempts: 0 });
  app.save(r);
  kick(app);
}

// Адрес этого сервера из строки запуска: serve --http 127.0.0.1:8030
function selfAddress() {
  const args = $os.args;
  for (let i = 0; i < args.length; i++) {
    let v = "";
    if (args[i] === "--http") v = args[i + 1] || "";
    else if (String(args[i]).indexOf("--http=") === 0) v = String(args[i]).slice(7);
    if (v) return v.replace(/^0\.0\.0\.0:/, "127.0.0.1:");
  }
  return "127.0.0.1:8090";
}

// Разбудить отправку, не дожидаясь её.
function kick(app) {
  const store = app.store();
  const pending = store.get("push-kick");
  if (pending && Date.now() - Number(pending) < 10000) return; // уже разбудили, та отправка заберёт и эту строку
  store.set("push-kick", String(Date.now()));
  let secret = store.get("push-secret");
  if (!secret) {
    secret = $security.randomString(40);
    store.set("push-secret", secret);
  }
  try {
    $os.cmd("sh", "-c", 'curl -s -m 120 -X POST -H "X-Zakup-Push: $1" "http://$2/api/zakup/push/flush" >/dev/null 2>&1 &', "sh", secret, selfAddress()).run();
  } catch (_) {/* нет sh или curl — очередь разберёт cron */}
}

function devicesFor(app, q) {
  if (q.getString("device")) return app.findRecordsByFilter("push_devices", "id = {:d}", "", 1, 0, { d: q.getString("device") });
  if (q.getString("user")) {
    return app.findRecordsByFilter("push_devices", "user = {:u} && user.blocked = false && user.company.status != 'blocked'", "", 0, 0, { u: q.getString("user") });
  }
  return app.findRecordsByFilter(
    "push_devices",
    "user.company = {:c} && user.role != 'courier' && user.blocked = false && user.company.status != 'blocked'",
    "", 0, 0, { c: q.getString("company") }
  );
}

// Одно сообщение на один телефон. Возвращает: ok, gone (приложение удалено), retry (сбой, повторить), bad (не повторять).
function sendOne(app, key, device, q) {
  const data = { kind: "zakup" };
  if (q.getString("order")) data.order = q.getString("order");
  const base = $os.getenv("ZAKUP_FCM_URL") || "https://fcm.googleapis.com"; // другой адрес — только для теста
  const r = $http.send({
    url: base + "/v1/projects/" + key.project_id + "/messages:send",
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken(app, key) },
    body: JSON.stringify({
      message: {
        fid: device.getString("fid"),
        notification: { title: "Zakup.KG", body: q.getString("text") },
        data: data,
        android: { priority: "HIGH", ttl: "86400s", notification: { channel_id: "zakup_main" } },
      },
    }),
    timeout: 15,
  });
  if (r.statusCode === 200) return "ok";
  const answer = toString(r.body);
  // Только явное «не зарегистрирован»: простой 404 бывает и от неверного project_id, телефоны тогда удалять нельзя
  if (r.statusCode === 404 && answer.indexOf("UNREGISTERED") !== -1) return "gone";
  if (r.statusCode === 401) app.store().remove("push-token");
  app.logger().warn("Push не отправлен", "status", r.statusCode, "answer", answer.slice(0, 300));
  return r.statusCode === 401 || r.statusCode === 429 || r.statusCode >= 500 ? "retry" : "bad";
}

// Разобрать очередь. Строка сначала удаляется, потом отправляется: две отправки сразу не пошлют одно и то же дважды.
function flush(app) {
  app.store().remove("push-kick");
  if (!enabled()) return 0;
  const key = JSON.parse(toString($os.readFile(keyPath())));
  const later = [];
  let sent = 0;
  for (;;) {
    const rows = app.findRecordsByFilter("push_queue", "id != ''", "created", 50, 0);
    if (!rows.length) break;
    for (const q of rows) {
      const res = app.db().newQuery("DELETE FROM push_queue WHERE id = {:id}").bind({ id: q.id }).execute();
      if (Number(res.rowsAffected()) !== 1) continue; // забрала другая отправка
      const age = Date.now() - new Date(q.getString("created").replace(" ", "T")).getTime();
      if (age > MAX_AGE_MIN * 60000) continue;
      for (const d of devicesFor(app, q)) {
        let how = "retry";
        try { how = sendOne(app, key, d, q); } catch (err) { app.logger().warn("Push не отправлен", "error", String(err)); }
        if (how === "ok") sent++;
        if (how === "gone") app.delete(d);
        if (how === "retry" && q.getInt("attempts") + 1 < MAX_ATTEMPTS) later.push([q, d.id]);
      }
    }
  }
  // Неудачные — обратно в очередь, только на тот же телефон; следующий cron повторит через минуту.
  for (const [q, device] of later) {
    const r = new Record(app.findCollectionByNameOrId("push_queue"));
    r.load({ company: q.getString("company"), user: q.getString("user"), device: device, text: q.getString("text"), order: q.getString("order"), attempts: q.getInt("attempts") + 1 });
    app.save(r);
  }
  return sent;
}

module.exports = { enabled, enqueue, flush };
