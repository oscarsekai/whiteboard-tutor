// 老師設定裡 server 與網頁都要用的固定文字與選項。
import type { CheckItemId, ModelOption, SourceView } from './lesson.ts';

/** 測試的每一項叫什麼。 */
export const CHECK_NAMES = {
  start: '啟動得了、連得上', lock: '檔案鎖有效', tools: '讀檔工具關掉了', format: '寫得出白板的格式', vision: '看得懂圖',
} satisfies Record<CheckItemId, string>;

/** 問題不在這裡、學習者自己能處理的原因：說出來就清楚了，不必再附程式的訊息。 */
const OUTSIDE_REASONS = ['login', 'quota', 'model', 'network'] as const;
/** 沒登入、額度用完、型號不能用、連不上。錯誤：無。副作用：無。 */
export type OutsideReason = (typeof OUTSIDE_REASONS)[number];
/** 是不是上面列的原因；不是時 null。錯誤：無。副作用：無。 */
export const outsideReason = (code: unknown): OutsideReason | null => OUTSIDE_REASONS.find((r) => r === code) ?? null;
/** 看圖測試沒測成的錯誤碼：模型 API 的說法不同，所以分開。 */
export type CheckCode = `${'agent' | 'api'}_${OutsideReason}`;
/** 是不是看圖測試沒測成的錯誤碼。錯誤：無。副作用：無。 */
export const isCheckCode = (code: string): code is CheckCode => /^(agent|api)_/.test(code) && outsideReason(code.split('_')[1]) !== null;

/** 兩種來源各自的說法，攤成照錯誤碼查的一份；more 是每一條後面都要接的話。錯誤：無。副作用：無。 */
export const byCheckCode = (
  { agent, api }: Record<'agent' | 'api', Record<OutsideReason, string>>, more = '',
): Record<CheckCode, string> => ({
  agent_login: agent.login + more, agent_quota: agent.quota + more, agent_model: agent.model + more, agent_network: agent.network + more,
  api_login: api.login + more, api_quota: api.quota + more, api_model: api.model + more, api_network: api.network + more,
});

/** 測試或試講時 AI 沒辦法完成的原因，照代碼對固定文字。 */
export const CHECK_PROBLEM = {
  login: '還沒登入，或登入過期了。請在終端機登入後再測一次。',
  quota: '這個帳號的額度用完了。',
  model: '這個模型不能用，請確認模型名稱。',
  network: '連不到網路上的服務。',
  start: '程式啟動不了。',
  lock: '這台電腦的檔案鎖用不了。',
  crashed: '沒有完成。',
  too_long: '內容超過它能收的長度。',
  tool: '它用了不該開的工具，已經停掉。',
};
/** 模型 API 不用在終端機登入，說法不同。 */
export const API_CHECK_PROBLEM = { ...CHECK_PROBLEM, login: 'API key 不對，或沒有權限。', network: '連不到這個服務，請確認網址，以及服務有沒有在跑。' };
/** AI 沒辦法完成的原因；不認得的代碼是空字串。 */
export const checkProblem = (kind: SourceView['kind'], code: string): string => {
  const texts: Record<string, string> = kind === 'api' ? API_CHECK_PROBLEM : CHECK_PROBLEM;
  return texts[code] ?? '';
};

/** 用它自己的預設模型時叫什麼。 */
export const PRESET_NAME = '預設模型';
/** 模型名稱都一樣、另外給強度的；第一格是不指定。錯誤：無。副作用：無。 */
export const levelsOf = (model: string, efforts: string[]): ModelOption['levels'] =>
  ['', ...efforts].map((effort) => ({ id: effort, model, effort }));
/** 自己填的指令、模型 API 只有設定裡的那一個模型；沒填模型名稱就寫來源的名字。錯誤：無。副作用：無。 */
export const ownModel = ({ name, model, efforts }: Pick<SourceView, 'name' | 'model' | 'efforts'>): ModelOption =>
  ({ name: model || name, preset: model === '', levels: levelsOf(model, efforts) });

/** 學習者可以填的長度上限（字）。 */
export const MAX_CHARS_RANGE = { min: 1000, max: 2_000_000 };

/** 相容 OpenAI 的網址能不能用。帳號密碼寫在網址裡的不收：網址會回給網頁，而且 fetch 不接受。 */
export function isServiceUrl(text: string): boolean {
  const url = URL.parse(text);
  return url !== null && /^https?:$/.test(url.protocol) && !url.username && !url.password;
}

/** 資料夾或程式的位置為什麼不能用。 */
export const PLACE_PROBLEMS = {
  not_absolute: '要填完整路徑', not_folder: '這不是資料夾', missing: '找不到這個資料夾', home: '不能開放家目錄或它的上一層',
  private: '不能開放放課程或 API key 的資料夾',
  project: '不能開放白板家教自己的資料夾，裡面的和包含它的也不行',
  program_private: '程式不能放在課程或 API key 的資料夾裡', program_moved: '程式換了位置，請填它現在真正的位置',
};
/** 位置不能用的原因有哪幾種。 */
export type PlaceProblem = keyof typeof PLACE_PROBLEMS;
/** 是不是上面列的原因。 */
export const isPlaceProblem = (v: string): v is PlaceProblem => v in PLACE_PROBLEMS;
