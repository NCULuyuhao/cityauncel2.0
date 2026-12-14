// Local sandbox only. Never import a production .env or invoke a rebuild script.
const fs = require("node:fs");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
process.chdir(__dirname);
const file = ".local-db.env";
const mode = process.argv[2] || "start";
if (mode === "check-web" || mode === "api") {
  const dirty = fs.existsSync("backend/.env") ||
    fs.readdirSync("frontend").some(name => /^\.env($|\.(local|development)(\.|$))/i.test(name)) ||
    Object.keys(process.env).some(key => /^VITE_/i.test(key));
  if (dirty) throw Error("Use a clean local copy without .env overrides or inherited VITE_ settings");
  if (mode === "check-web") process.exit(0);
}
if (!["start", "stop", "api"].includes(mode)) throw Error("Unknown local command");
const random = () => crypto.randomBytes(32).toString("hex");
if (mode === "start" && !fs.existsSync(file)) {
  fs.writeFileSync(file, `CITY_LOCAL_PASSWORD=${random()}\nCITY_LOCAL_JWT=${random()}\n`, {flag:"wx",mode:0o600});
}
const config = require("node:util").parseEnv(fs.readFileSync(file,"utf8"));
if (![config.CITY_LOCAL_PASSWORD,config.CITY_LOCAL_JWT].every(s => /^[a-f0-9]{64}$/.test(s))) {
  throw Error("Invalid local configuration");
}
if (mode === "api") {
  for (const key of Object.keys(process.env)) {
    if (/^(AZURE_|OPENAI_|DEEPGRAM_)/.test(key)) delete process.env[key];
  }
  Object.assign(process.env, {
    DB_HOST:"127.0.0.1", DB_PORT:"33062", DB_NAME:"cityauncel_game_system",
    DB_USER:"citylocal", DB_PASSWORD:config.CITY_LOCAL_PASSWORD,
    JWT_SECRET:config.CITY_LOCAL_JWT, PORT:"3001", HOST:"127.0.0.1",
    NODE_ENV:"development", CORS_ORIGIN:"http://127.0.0.1:5173",
    DOTENV_CONFIG_PATH:path.resolve(file)
  });
  process.chdir("backend");
  async function start() {
    const pool = require("./backend/src/db.js");
    const [rows] = await pool.query("SELECT id FROM users LIMIT 1");
    if (!rows.length) {
      const bcrypt = require("node:module").createRequire(path.resolve("package.json"))("bcrypt");
      const password = random().slice(0, 16);
      await pool.execute("INSERT INTO users(username, password_hash, role) VALUES (?, ?, 'teacher')",
        ["local_teacher", await bcrypt.hash(password, 10)]);
      console.log("Local teacher: local_teacher /", password, "(save this one-time display)");
    }
    require("./backend/src/server.js");
  }
  start().catch(() => {
    console.error("Local database unavailable. Check npm run local:db and .local-db.env");
    process.exit(1);
  });
} else {
  const args = mode === "stop" ? ["stop"] : ["up","-d","--wait"];
  execFileSync("docker",["compose","-p","citylocal2","--env-file",file,"-f","compose.local.yaml",...args],
    {stdio:"inherit",env:{...process.env,...config}});
}
