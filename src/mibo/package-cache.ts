import { openDatabaseAsync } from "expo-sqlite";
import { digestStringAsync, CryptoDigestAlgorithm } from "expo-crypto";
import { allPageKeys, type AssetCache, type PackageDirectory } from "./mibo-package";

let pending: ReturnType<typeof openDatabaseAsync> | undefined;
function database() {
  return (pending ??= openDatabaseAsync("mibo-plugin-cache.db")
    .then(async (db) => {
      await db.execAsync(
        "CREATE TABLE IF NOT EXISTS resources (scope TEXT, id TEXT, value TEXT NOT NULL, PRIMARY KEY(scope,id));",
      );
      return db;
    })
    .catch((e) => {
      pending = undefined;
      throw e;
    }));
}
export function packageCache(scope: string): AssetCache & {
  directory(): Promise<PackageDirectory | undefined>;
  reconcile(directory: PackageDirectory | undefined): Promise<void>;
} {
  return {
    sha: (text) => digestStringAsync(CryptoDigestAlgorithm.SHA256, text),
    async read(key) {
      return (
        await (
          await database()
        ).getFirstAsync<{ value: string }>("SELECT value FROM resources WHERE scope=? AND id=?", scope, key)
      )?.value;
    },
    async write(key, html) {
      await (await database()).runAsync("INSERT OR REPLACE INTO resources VALUES(?,?,?)", scope, key, html);
    },
    async directory() {
      const text = await this.read("index");
      const d: PackageDirectory | undefined = text ? JSON.parse(text) : undefined;
      return d?.protocol === 1 && Array.isArray(d.items) ? d : undefined;
    },
    async reconcile(directory) {
      const keep = new Set(directory ? allPageKeys(scope, directory) : []);
      await (
        await database()
      ).withExclusiveTransactionAsync(async (tx) => {
        const keys = await tx.getAllAsync<{ id: string }>("SELECT id FROM resources WHERE scope=?", scope);
        for (const { id } of keys)
          if (!keep.has(id)) await tx.runAsync("DELETE FROM resources WHERE scope=? AND id=?", scope, id);
        if (directory?.items.length)
          await tx.runAsync(
            "INSERT OR REPLACE INTO resources VALUES(?,?,?)",
            scope,
            "index",
            JSON.stringify(directory),
          );
      });
    },
  };
}
