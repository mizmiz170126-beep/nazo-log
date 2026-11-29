import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const build = (env: Record<string, string>) =>
  spawnSync(process.execPath, ['scripts/build-catalog.mjs'], { cwd: ROOT, env: { ...process.env, CATALOG_DATE: '2026-01-01', ...env }, encoding: 'utf8' });

describe('公開済みIDの保全（利用者の記録が参照するIDを消さない）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nazolog-ids-'));
  const env = { CATALOG_OUT_DIR: path.join(tmp, 'out'), CATALOG_ID_MAP: path.join(tmp, 'idmap.json'), CATALOG_REPORT: path.join(tmp, 'report.md') };

  it('公開済みの作品・開催・団体のIDがすべてカタログに残っている', () => {
    const r = build(env);
    expect(r.status, r.stderr).toBe(0);
    const cat = JSON.parse(fs.readFileSync(path.join(tmp, 'out', 'catalog.json'), 'utf8'));
    const prot = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/protected-ids.json'), 'utf8'));
    const have = { works: new Set(cat.works.map((w: any) => w.id)), events: new Set(cat.events.map((e: any) => e.id)), organizers: new Set(cat.organizers.map((o: any) => o.id)) };
    for (const kind of ['works', 'events', 'organizers'] as const) {
      const lost = prot[kind].filter((id: string) => !have[kind].has(id));
      expect(lost, `${kind} が消えています`).toEqual([]);
    }
    // 作品・開催のIDが重複していない／開催は存在する作品を指す
    expect(new Set(cat.works.map((w: any) => w.id)).size).toBe(cat.works.length);
    expect(new Set(cat.events.map((e: any) => e.id)).size).toBe(cat.events.length);
    for (const e of cat.events) expect(have.works.has(e.workId), `開催 ${e.id} の作品がありません`).toBe(true);
  }, 120000);

  it('公開済みIDが1つでも欠けるなら、ビルドは失敗する', () => {
    const bogus = path.join(tmp, 'protected.json');
    fs.writeFileSync(bogus, JSON.stringify({ works: ['w_does_not_exist'], events: [], organizers: [] }));
    const r = build({ ...env, CATALOG_PROTECTED: bogus });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('公開済みのIDがカタログから消えます');
  }, 120000);
});

// ---- 公開中のカタログとの照合（--live-guard）
import http from 'node:http';
import { spawn } from 'node:child_process';

const buildAsync = (env: Record<string, string>, args: string[] = []) =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const p = spawn(process.execPath, ['scripts/build-catalog.mjs', ...args], { cwd: ROOT, env: { ...process.env, CATALOG_DATE: '2026-01-01', ...env } });
    let stdout = '', stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('close', (status) => resolve({ status, stdout, stderr }));
  });

describe('公開中のカタログとの照合', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nazolog-live-'));
  const none = path.join(tmp, 'none.json');
  fs.writeFileSync(none, JSON.stringify({ works: [], events: [], organizers: [] }));
  const env = (extra: Record<string, string> = {}) => ({ CATALOG_OUT_DIR: path.join(tmp, 'out'), CATALOG_ID_MAP: path.join(tmp, 'idmap.json'), CATALOG_REPORT: path.join(tmp, 'report.md'), CATALOG_PROTECTED: none, ...extra });
  const serve = (body: unknown) =>
    new Promise<{ url: string; close: () => void }>((resolve) => {
      const srv = http.createServer((_, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); });
      srv.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${(srv.address() as any).port}/catalog.json`, close: () => srv.close() }));
    });

  it('公開中のカタログにあるIDが、新しいビルドに無ければ失敗する', async () => {
    const s = await serve({ version: 'v0', works: [{ id: 'w_gone_from_build' }], events: [], organizers: [] });
    const r = await buildAsync(env({ CATALOG_LIVE_URL: s.url }), ['--live-guard']);
    s.close();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('公開済みのIDがカタログから消えます');
    expect(r.stderr).toContain('w_gone_from_build');
  }, 60000);

  it('意図して取り除くIDだけを allow-removal に書けば、通る', async () => {
    const s = await serve({ version: 'v0', works: [{ id: 'w_gone_from_build' }], events: [], organizers: [] });
    const allow = path.join(tmp, 'allow.json');
    fs.writeFileSync(allow, JSON.stringify({ works: ['w_gone_from_build'] }));
    const r = await buildAsync(env({ CATALOG_LIVE_URL: s.url, CATALOG_ALLOW_REMOVAL: allow }), ['--live-guard']);
    s.close();
    expect(r.status, r.stderr).toBe(0);
  }, 60000);

  it('公開中のカタログを取得できなくても、保存済みの一覧だけで続行する（警告のみ）', async () => {
    const r = await buildAsync(env({ CATALOG_LIVE_URL: 'http://127.0.0.1:9/catalog.json' }), ['--live-guard']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain('公開中のカタログを取得できなかった');
  }, 60000);

  it('--live-guard なしでは、ネットワークに接続しない', async () => {
    const r = await buildAsync(env({ CATALOG_LIVE_URL: 'http://127.0.0.1:9/catalog.json' }));
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toContain('公開中のカタログを取得できなかった');
  }, 60000);
});
