// 各個課程動作共用的東西，由 ../index.ts 接好。
import type { Library } from '../../library/index.ts';
import type { Uploads } from '../../library/uploads.ts';
import type { Reviews } from '../../review/review.ts';
import type { Teachers } from '../../teacher/index.ts';
import type { LessonFor } from '../lesson-for.ts';
import type { Push } from '../push.ts';
import type { Queue } from '../queue.ts';
import type { SlowCheck } from '../slow-check.ts';
import type { Runs } from './runs.ts';
import type { State } from './state.ts';

export interface Room {
  library: Library;
  uploads: Uploads;
  reviews: Reviews;
  teachers: Teachers;
  queue: Queue;
  push: Push;
  state: State;
  runs: Runs;
  slowCheck: SlowCheck;
  lessonFor: LessonFor;
}
