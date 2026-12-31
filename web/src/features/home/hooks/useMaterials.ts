import type { Material } from '@shared/lesson.ts';
import { findOverLimit } from '@shared/materials.ts';
import { materialFileCode } from '@shared/rules.ts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ApiError, errorCode, readFileData } from '@/api/client.ts';
import { createMaterial, removeMaterial } from '@/features/home/api/index.ts';
import { useText } from '@/shared/language/index.ts';
import { lookup, type Text } from '@/shared/text/index.ts';
import { whyRefused } from '@/shared/utils/whyRefused/index.ts';
import { teachersQueryOptions } from './homeQueries.ts';

/** 檢查教材時多久看一次老師是不是在測看圖。 */
const TESTING_REFRESH_MS = 1000;

/** 用現在的語言說；存的是說法不是字，換語言時跟著換。 */
export type Say = (t: Text) => string;
/** 附上的一份教材；material 是檢查通過之後才有。problem 是沒附上的原因，或沒移除成。 */
export interface Attached {
  key: string;
  name: string;
  state: 'checking' | 'ready' | 'removing' | 'failed';
  material: Material | null;
  problem: Say | null;
}

const explain = (e: Error): Say => (t) => {
  const code = errorCode(e) ?? '';
  return whyRefused(code, e instanceof ApiError ? e.items : [], t) ?? lookup(t.home.startProblem, code) ?? t.home.notAttached;
};

/**
 * 首頁附上的教材：附上時就送去檢查，一次檢查一份。
 * - loading：list 裡有 checking 的，這時 blocked 為 true，不能開課；testing 為 true 是在確認老師看不看得懂圖。
 * - 錯誤：每一份自己的 problem；合計超過上限時 over 是原因，blocked 為 true，要移除幾份才能開課。
 * - 空資料：list 是空陣列。
 * expire：這幾份在 server 上已經不在了，改成沒附上。clear：全部移除。
 * 副作用：檔案存在 server，remove 與 clear 會刪除。函式每次 render 都是新的參考。
 */
export function useMaterials() {
  const { materials: words } = useText();
  const [list, setList] = useState<Attached[]>([]);
  /** 還沒檢查完的；中止就是移除：檢查到一半的 server 會刪掉，還沒輪到的不送。 */
  const unchecked = useRef(new Map<string, AbortController>());
  const nextKey = useRef(0);
  const change = (key: string, to: Partial<Attached>) => setList((all) => all.map((a) => (a.key === key ? { ...a, ...to } : a)));
  const forget = (key: string) => setList((all) => all.filter((a) => a.key !== key));

  const remove = useMutation({
    mutationFn: (o: { key: string; id: string }) => removeMaterial(o.id),
    onSuccess: (_, { key }) => forget(key),
    onError: (e, { key }) =>
      errorCode(e) === 'not_found' ? forget(key) : change(key, { state: 'ready', problem: (t) => t.home.notRemoved }),
  });
  const add = useMutation({
    scope: { id: 'materials' }, // 排隊一份一份送：瀏覽器的連線有限，等看圖測試時不能全部占住
    mutationFn: async ({ source, signal }: { key: string; source: File | string; signal: AbortSignal }) => {
      if (signal.aborted) return null;
      const input =
        typeof source === 'string'
          ? { kind: 'url' as const, url: source }
          : { kind: 'file' as const, name: source.name, data: await readFileData(source) };
      return createMaterial(input, signal);
    },
    onSuccess: (material, { key, signal }) => {
      if (material && signal.aborted) remove.mutate({ key, id: material.id }); // 移除時剛好檢查完
      else if (material) change(key, { state: 'ready', material });
    },
    onError: (e, { key }) => change(key, { state: 'failed', problem: explain(e) }), // 已經移除的不在清單裡，不會出現
    onSettled: (_, __, { key }) => { unchecked.current.delete(key); },
  });

  const checking = list.some((a) => a.state === 'checking');
  const teachers = useQuery({ ...teachersQueryOptions, refetchInterval: checking ? TESTING_REFRESH_MS : false });
  const ready = list.flatMap((a) => (a.state === 'ready' && a.material ? [a.material] : []));
  const attach = (source: File | string) => {
    const key = String(nextKey.current++);
    const name = typeof source === 'string' ? source : source.name;
    const bad = typeof source === 'string' ? null : materialFileCode(name, source.size);
    setList((all) => [
      ...all,
      { key, name, state: bad ? 'failed' : 'checking', material: null, problem: bad && ((t) => t.materials[bad]) },
    ]);
    if (bad) return;
    const controller = new AbortController();
    unchecked.current.set(key, controller);
    add.mutate({ key, source, signal: controller.signal });
  };
  const drop = ({ key, state, material }: Attached) => {
    if (state === 'removing') return;
    unchecked.current.get(key)?.abort();
    if (!material) return forget(key);
    change(key, { state: 'removing', problem: null });
    remove.mutate({ key, id: material.id });
  };
  const over = findOverLimit(ready);
  return {
    list,
    blocked: checking || over !== null,
    testing: checking && teachers.data?.sources.find((s) => s.id === teachers.data.defaultId)?.testing === true,
    ids: ready.map((m) => m.id), over: over && words.over(over.name, over.count, over.unit),
    attachFiles: (files: File[]) => files.forEach(attach),
    attachUrl: attach,
    remove: drop,
    clear: () => list.forEach(drop),
    expire: (ids: string[]) =>
      setList((all) =>
        all.map((a) =>
          a.material && ids.includes(a.material.id) ? { ...a, state: 'failed', material: null, problem: (t: Text) => t.materials.gone } : a,
        ),
      ),
  };
}
