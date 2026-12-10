import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openStore } from "./store.js";
import { createApp } from "./http.js";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const path =
  process.env.SETTLEMENT_DB || resolve(root, "data", "desk.sqlite");
if (path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true });
const port = Number(process.env.PORT ?? 4313);
const store = openStore(
  path,
  undefined,
  process.env.SETTLEMENT_UPLOADS ?? "local",
);
const server = createApp(store, resolve(root, "dist"));
server.listen(port, "127.0.0.1", () =>
  console.log(
    "Settlement Review listening at http://127.0.0.1:" + server.address().port,
  ),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => server.close(() => store.close()));
