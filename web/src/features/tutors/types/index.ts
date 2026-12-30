/** 自訂老師表單裡打到一半的內容。 */
export interface TutorDraft {
  name: string;
  how: string;
  color: string;
  /** 這張新增表單的編號：同一張送兩次只多一位。 */
  formId: string;
  /** 這次試講成功的句子；講法一改就清掉。 */
  sample: string;
}
