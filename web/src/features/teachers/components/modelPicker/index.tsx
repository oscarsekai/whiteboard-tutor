import type { CheckItemId, ModelOption, SourceView } from '@shared/lesson.ts';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { SourceIcon } from '@/features/teachers/components/sourceIcon/index.tsx';
import { isNotInstalled } from '@/features/teachers/domain/isNotInstalled/index.ts';
import {
  failedItems,
  isOption,
  levelAt,
  levelFor,
  levelName,
  optionsOf,
  usedFailedItems,
} from '@/features/teachers/domain/models/index.ts';
import { useModels } from '@/features/teachers/hooks/useModels.ts';
import type { Picked } from '@/features/teachers/types/index.ts';
import { serverName, serverText } from '@/shared/domain/serverText/index.ts';
import { useLanguage, useText } from '@/shared/language/index.ts';
import styles from './styles.module.css';

/** 拉桿停下來多久才算選好。 */
const SETTLE_MS = 300;

/** 拉桿的底色要知道現在在第幾格、一共幾格，執行時才知道，所以寫在 style。 */
const track = (at: number, gaps: number): CSSProperties & Record<'--at' | '--gaps', number> => ({ '--at': at / gaps, '--gaps': gaps });

interface Props {
  sources: SourceView[];
  /** 現在用的，打勾。 */
  value: Picked | null;
  onPick(source: SourceView, next: Picked): void;
  /** 打開老師設定：填指令、模型 API、看測試結果。 */
  onSettings(): void;
}

/** 選哪一家、哪個模型、想多深；點了就換，沒有確認鈕。 */
export function ModelPicker({ sources, value, onPick, onSettings }: Props) {
  const { teachers: t } = useText();
  const language = useLanguage();
  const shownName = (s: SourceView) => serverName(s.name, language);
  const reason = (s: SourceView) => serverText(s.reason ?? '', language) || t.unusable;
  /** 只說是哪幾項沒通過；AI 程式說的原因在老師設定。 */
  const names = (items: CheckItemId[]) => items.map((i) => t.checks[i]);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState(value?.sourceId ?? null);
  const [drag, setDrag] = useState<number | null>(null);
  const { modelsOf, status } = useModels(sources);
  const usable = sources.filter((s) => s.available);
  const viewing = sources.find((s) => s.id === tab) ?? usable[0];
  const list = (s: SourceView) => optionsOf(s, modelsOf(s.id), value);
  const words = query.trim().toLowerCase();
  const shown = words
    ? usable
        .map((s) => ({
          s,
          options: list(s).filter((o) =>
            `${shownName(s)} ${o.name} ${o.levels.map((l) => l.model).join(' ')}`.toLowerCase().includes(words),
          ),
        }))
        .filter((g) => g.options.length)
    : viewing?.available ? [{ s: viewing, options: list(viewing) }] : [];
  const inUse = usable.find((s) => s.id === value?.sourceId);
  const option = inUse && value ? list(inUse).find((o) => isOption(o, value.model)) : undefined;
  const at = !option || !value ? 0 : Math.min(drag ?? levelAt(option, value), option.levels.length - 1);

  // 停下來那一刻才算是哪個模型：剛點了模型就拉，不能套到前一個
  const settle = useRef<{ timer: number; run(): void } | null>(null);
  const cancelSlide = () => {
    clearTimeout(settle.current?.timer);
    settle.current = null;
    setDrag(null);
  };
  const commit = useRef((_n: number) => {});
  useEffect(() => {
    commit.current = (n) => {
      const level = option?.levels[n];
      if (inUse && level) onPick(inUse, { sourceId: inUse.id, model: level.model, effort: level.effort });
    };
  });
  // 還沒停下來就收起選單，拉到哪裡照樣算數
  useEffect(() => () => {
    if (!settle.current) return;
    clearTimeout(settle.current.timer);
    settle.current.run();
  }, []);
  const slide = (n: number) => {
    if (!option || !inUse || failedItems(inUse, option, option.levels[n])) return;
    setDrag(n);
    clearTimeout(settle.current?.timer);
    const run = () => {
      settle.current = null;
      setDrag(null);
      commit.current(n);
    };
    settle.current = { timer: window.setTimeout(run, SETTLE_MS), run };
  };
  /** 方向鍵跳過不能選的那一格，不然會卡在它前面。 */
  const step = (e: KeyboardEvent) => {
    if (!option || !inUse) return;
    const way = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -1, End: 1 }[e.key];
    if (way === undefined) return;
    e.preventDefault();
    const ok = option.levels.map((l, i) => (failedItems(inUse, option, l) ? -1 : i)).filter((i) => i >= 0);
    let next: number | undefined;
    if (e.key === 'Home') next = ok[0];
    else if (e.key === 'End') next = ok.at(-1);
    else next = way > 0 ? ok.find((i) => i > at) : ok.findLast((i) => i < at);
    if (next !== undefined) slide(next);
  };

  /** 換到這個模型會用哪一格；每一格都沒通過是 null。 */
  const target = (s: SourceView, o: ModelOption) => {
    // 清單讀不到時只知道強度本身：同一家沿用，換一家就不指定
    const now = option?.levels[at]?.id ?? '';
    return levelFor(s, o, status(s.id) === 'unreadable' && s.id !== value?.sourceId ? '' : now);
  };
  const choose = (s: SourceView, o: ModelOption) => {
    const level = target(s, o);
    if (!level) return;
    cancelSlide();
    setTab(s.id);
    onPick(s, { sourceId: s.id, model: level.model, effort: level.effort });
  };
  const enter = () => {
    const first = shown.flatMap(({ s, options }) => options.map((o) => ({ s, o }))).find(({ s, o }) => target(s, o));
    if (first) choose(first.s, first.o);
  };
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || (e.target instanceof HTMLInputElement && e.target.type === 'range')) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-row]')];
    const now = rows.findIndex((r) => r === document.activeElement);
    e.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, now + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };
  const blocked = option && inUse ? option.levels.flatMap((l) => {
    const items = failedItems(inUse, option, l);
    return items && option.levels.length > 1 ? [{ id: l.id, items }] : [];
  }) : [];

  return (
    <div onKeyDown={move}>
      <div className={styles.search}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
        <input
          type="text"
          value={query}
          placeholder={t.searchHint}
          aria-label={t.search}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && words) {
              e.preventDefault();
              enter();
            }
          }}
        />
      </div>
      <div className={styles.columns}>
        <div className={styles.sources} role="group" aria-label={t.which}>
          {sources.map((s) => (
            <button
              key={s.id}
              type="button"
              className={s.available ? undefined : styles.off}
              aria-label={s.available ? shownName(s) : t.sourceProblem(shownName(s), reason(s))}
              title={s.available ? shownName(s) : t.sourceProblem(shownName(s), reason(s))}
              aria-pressed={!words && s.id === viewing?.id}
              onClick={() => {
                setQuery('');
                setTab(s.id);
              }}
            >
              <SourceIcon source={s} />
              <small>{shownName(s)}</small>
              {!s.available && <small>{isNotInstalled(s) ? t.notInstalled : t.unusable}</small>}
            </button>
          ))}
          <button type="button" className={styles.gear} aria-label={t.settingsHint} title={t.settingsHint} onClick={onSettings}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
              <circle cx="15" cy="7" r="2" />
              <circle cx="9" cy="17" r="2" />
            </svg>
          </button>
        </div>
        <div className={styles.models} role="group" aria-label={t.models}>
          {!words && viewing && !viewing.available && <p>{t.sourceProblem(shownName(viewing), reason(viewing))}</p>}
          {!words && viewing?.available && status(viewing.id) === 'loading' && <p role="status">{t.asking(shownName(viewing))}</p>}
          {!words && viewing?.available && status(viewing.id) === 'unreadable' && <p role="status">{t.modelsUnread(shownName(viewing))}</p>}
          {shown.map(({ s, options }) => options.map((o) => {
            const on = value?.sourceId === s.id && isOption(o, value.model);
            const none = target(s, o) === null;
            const failed =
              on && value
                ? usedFailedItems(s, o, value)
                : none
                  ? [...new Set(o.levels.flatMap((l) => failedItems(s, o, l) ?? []))]
                  : null;
            return (
              <button
                key={`${s.id} ${o.name} ${o.levels[0].model}`}
                type="button"
                data-row
                aria-pressed={on}
                disabled={none && !on}
                onClick={() => {
                  if (!on) choose(s, o);
                }}
              >
                {words && <SourceIcon source={s} size={16} />}
                <span>{serverName(o.name, language)}{failed && <small>{t.failed(names(failed))}{on && !none ? t.retest : ''}</small>}</span>
                {on && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>}
              </button>
            );
          }))}
          {words && !shown.length && <p role="status">{t.noMatch}</p>}
          {!words && !usable.length && <p>{t.noneUsable}</p>}
        </div>
      </div>
      {option && option.levels.length > 1 && (
        <>
          <div className={styles.effort}>
            <b>{levelName(option.levels[at].id, t.levels)}</b>
            <input
              type="range"
              aria-label={t.effort}
              aria-valuetext={levelName(option.levels[at].id, t.levels)}
              min={0}
              max={option.levels.length - 1}
              step={1}
              value={at}
              style={track(at, option.levels.length - 1)}
              onKeyDown={step}
              onChange={(e) => slide(Number(e.target.value))}
            />
          </div>
          {blocked.length > 0 && (
            <ul className={styles.blocked}>
              {blocked.map((b) => (
                <li key={b.id}>{t.blocked(levelName(b.id, t.levels), names(b.items))}</li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
