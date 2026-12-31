// 模型 API 的供應商：還沒設定之前網頁就要顯示，所以放共用的地方。順序就是選單的順序。
interface Provider {
  /** 品牌名；null 是沒有，由畫面照介面的語言說明。 */
  name: string | null;
  /** 可以選的思考強度；空的代表不支援。 */
  efforts: string[];
}

/** 每一家的名稱與思考強度。錯誤：無。副作用：無。 */
export const PROVIDERS = {
  anthropic: { name: 'Anthropic', efforts: ['low', 'medium', 'high'] },
  openai: { name: 'OpenAI', efforts: ['low', 'medium', 'high'] },
  google: { name: 'Google', efforts: ['low', 'medium', 'high'] },
  openrouter: { name: 'OpenRouter', efforts: [] },
  compatible: { name: null, efforts: [] },
} satisfies Record<string, Provider>;

/** 供應商的代號。 */
export type ApiProvider = keyof typeof PROVIDERS;
/** 是不是認得的供應商。錯誤：無。副作用：無。 */
export const isProvider = (id: string): id is ApiProvider => Object.hasOwn(PROVIDERS, id);
/** 全部供應商，照選單的順序。錯誤：無。副作用：無。 */
export const PROVIDER_IDS = Object.keys(PROVIDERS).filter(isProvider);
