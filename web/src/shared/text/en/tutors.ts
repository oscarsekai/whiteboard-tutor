import { TUTOR_LIMITS } from '@shared/rules.ts';
import { common, TUTOR_DELETED } from './common.ts';
import type { Text } from '../zh/index.ts';

const TUTORS_BROKEN = 'The file with your teachers can’t be read, so you can’t add, edit or delete them right now.';
const saveTutor = {
  invalid: 'Something isn’t filled in correctly. Check the name, the way of talking and the color.',
  name_taken: 'That name is taken. Try another one.',
  tutor_limit: `You already have ${TUTOR_LIMITS.count} teachers of your own. Delete one first.`,
  not_found: TUTOR_DELETED,
  tutors_broken: TUTORS_BROKEN,
  not_saved: 'That didn’t save, and nothing changed. Please try again.',
  ...common,
};

/** 自訂老師的英文字。錯誤：無。副作用：無。 */
export const tutors: Text['tutors'] = {
  newTitle: 'Create a teacher', editTitle: (name) => `Edit ${name}`, someone: 'teacher', thisOne: 'this teacher', broken: TUTORS_BROKEN,
  name: 'Name',
  nameExample: 'For example: Grandma',
  color: 'Portrait color',
  colors: {
    '#f3c9c0': 'Coral',
    '#f6dc9a': 'Yellow',
    '#cfe3b4': 'Green',
    '#bfe0e6': 'Light blue',
    '#cbd3f0': 'Blue',
    '#e2cdea': 'Purple',
  },
  how: 'How they talk',
  howHint: 'In your own words: who they sound like, what examples they use, fast or slow',
  stuck: 'Not sure what to write?',
  examples: [
    {
      name: 'Grandma',
      how: 'Like a grandma chatting with her grandchild. Uses shopping and cooking as examples, goes slowly, and often asks if I followed',
    },
    { name: 'Commentator', how: 'Like a baseball commentator who calls every step as an at-bat, with real tension at the key moments' },
    {
      name: 'Senior',
      how: 'Like a friend two years ahead of me at school. Gets straight to the point and mentions what they once got wrong',
    },
  ],
  topic: 'The topic is always “Why does a social network get stuck when a celebrity posts?”',
  trying: 'Thinking about how to say it… This usually takes a few seconds, up to half a minute.',
  tryStart: 'Hear a sample',
  tryAgain: 'Hear another sample',
  tryRestart: 'Start over',
  costs: 'Uses the AI you picked once',
  costsLesson: 'Uses this lesson’s AI once',
  saveAnyway: 'You can save anyway.',
  note:
    'This only changes how they talk. Checking facts, what counts as correct, and ' +
    'when answers are revealed stay the same as for every teacher.',
  saveNew: 'Save and use',
  save: 'Save',
  remove: 'Delete this teacher',
  confirm: (name) => `Delete ${name}? Your lessons stay, and Professor Wen takes over from here.`, removeYes: 'Delete', removeNo: 'Keep',
  saveProblem: saveTutor,
  saveDefault: 'That didn’t save. Please try again.',
  deletedForm: `${TUTOR_DELETED} Press save again to add them as a new one.`,
  removeProblem: { ...saveTutor, not_saved: 'That wasn’t deleted. Please try again.' },
  removeDefault: 'That wasn’t deleted. Please try again.',
  trialProblem: {
    replaced: 'Another sample was started.',
    no_teacher: 'Can’t play a sample right now.',
    check_failed: 'The AI didn’t pass the check, so there is no sample. Test it in teacher settings to see which step failed.',
    timeout: 'It took too long, so it was stopped.',
    failed: 'The AI didn’t finish.',
    not_found: 'Can’t find this lesson, so there is no sample.',
    invalid: 'The name or the way of talking is empty or too long.',
    ...common,
  },
  trialDefault: 'That didn’t work. Please try again.',
};
