import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { LessonPage } from '@/features/classroom/lesson/index.tsx';
import { StartPage } from '@/features/home/start/index.tsx';
import { ChangeTeacher } from '@/features/teachers/changeTeacher/index.tsx';
import { TeacherMenu } from '@/features/teachers/components/teacherMenu/index.tsx';
import { TeacherName } from '@/features/teachers/components/teacherName/index.tsx';
import { TestingNote } from '@/features/teachers/components/testingNote/index.tsx';
import { afterPick } from '@/features/teachers/hooks/usePickTeacher.ts';
import { TeacherSettings } from '@/features/teachers/settings/index.tsx';
import { TutorEditor, type TutorEditorProps } from '@/features/tutors/editor/index.tsx';

// feature 之間不互相引用，要用到別人的都在這裡接上
const Editor = (props: Omit<TutorEditorProps, 'TestingNote'>) => <TutorEditor {...props} TestingNote={TestingNote} />;

const root = createRootRoute();
const start = createRoute({
  getParentRoute: () => root,
  path: '/',
  component: () => <StartPage TeacherSettings={TeacherSettings} TeacherMenu={TeacherMenu} TutorEditor={Editor} afterPick={afterPick} />,
});
const lesson = createRoute({
  getParentRoute: () => root, path: 'lessons/$id',
  // 換一堂課就整頁重來，不沿用上一堂的播放狀態
  component: function Lesson() {
    const { id } = lesson.useParams();
    return (
      <LessonPage
        key={id}
        id={id}
        ChangeTeacher={ChangeTeacher}
        TeacherName={TeacherName}
        TeacherSettings={TeacherSettings}
        TutorEditor={Editor}
      />
    );
  },
});

export const router = createRouter({ routeTree: root.addChildren([start, lesson]) });

declare module '@tanstack/react-router' {
  interface Register { router: typeof router }
}
