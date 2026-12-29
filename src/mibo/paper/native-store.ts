import { openDatabaseAsync } from 'expo-sqlite';
import { randomUUID } from 'expo-crypto';
import { useEffect, useMemo } from 'react';
import type { MiBoCredential } from '../credential-store';
import type { MiBoLink } from '../link';
import { PaperClient, extractHeader, type LibraryHeader, type LocalPages } from './client';

/** Only notes, journals and their queued edits belong in this offline replica. */
function localStore(identity: string): LocalPages {
  const db = openDatabaseAsync('mibo-paper-' + identity + '.db').then(async (database) => {
    await database.execAsync(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS parts (id TEXT, start INTEGER, body TEXT, PRIMARY KEY(id,start));`);
    return database;
  });
  return {
    async load() {
      const rows = await (await db).getAllAsync<{ id: string; body: string }>('SELECT id,body FROM records');
      const meta = rows.find((r) => r.id === 'header');
      if (!meta) return;
      const header = JSON.parse(meta.body) as LibraryHeader;
      const copies = Object.fromEntries(rows.filter((r) => r !== meta).map((r) => [r.id, JSON.parse(r.body)]));
      return { ...header, copies };
    },
    async save(state, touched) {
      let written = false;
      await (
        await db
      ).withExclusiveTransactionAsync(async (tx) => {
        const last = await tx.getFirstAsync<{ body: string }>('SELECT body FROM records WHERE id=?', 'header');
        if ((last ? JSON.parse(last.body).version : 0) !== state.version - 1) return;
        const put = 'INSERT OR REPLACE INTO records(id,body) VALUES(?,?)';
        await tx.runAsync(put, 'header', JSON.stringify(extractHeader(state)));
        for (const id of touched) {
          if (state.copies[id]) await tx.runAsync(put, id, JSON.stringify(state.copies[id]));
          else await tx.runAsync('DELETE FROM records WHERE id=?', id);
        }
        written = true;
      });
      return written;
    },
    async readPart(id, offset) {
      const part = await (
        await db
      ).getFirstAsync<{ body: string }>('SELECT body FROM parts WHERE id=? AND start=?', id, offset);
      return part?.body;
    },
    async writePart(id, offset, data) {
      await (await db).runAsync('INSERT OR REPLACE INTO parts VALUES (?,?,?)', id, offset, data);
    },
  };
}

export function usePaperClient(
  active: MiBoCredential | undefined,
  link: React.RefObject<MiBoLink | undefined>,
  phase: string,
  generation: string | undefined,
  support: boolean,
  revision?: string,
) {
  const enabled = phase !== 'revoked' && !!active;
  const scope = enabled
    ? [active.instanceId, active.deviceId, active.pairedAt].join('-').replace(/[^\w-]/g, '_')
    : undefined;
  const client = useMemo(() => (scope ? new PaperClient(localStore(scope), randomUUID) : undefined), [scope]);
  const connected = support && (phase === 'connected' || phase === 'needs-model');
  useEffect(() => {
    if (!client || !active) return;
    const selected = link.current;
    client.connect(
      connected
        ? async (request) => {
            if (!selected || selected !== link.current || !selected.matchesPairing(active))
              throw new Error('连接已切换');
            const result = await selected.rpc('paper', [request]);
            if (selected !== link.current) throw new Error('连接已切换');
            return result;
          }
        : undefined,
      generation ?? '',
    );
    return () => client.connect(undefined, '');
  }, [client, active, connected, link, generation]);
  useEffect(() => {
    if (connected) client?.requestSync(100);
  }, [client, connected, revision]);
  return client;
}
