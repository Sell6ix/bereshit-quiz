import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/join.page').then((m) => m.JoinPage), title: 'חידון בראשית' },
  { path: 'play', loadComponent: () => import('./pages/play.page').then((m) => m.PlayPage), title: 'חידון בראשית' },
  { path: 'host', loadComponent: () => import('./pages/host-setup.page').then((m) => m.HostSetupPage), title: 'הפעלת משחק' },
  { path: 'host/:pin', loadComponent: () => import('./pages/host-game.page').then((m) => m.HostGamePage), title: 'מסך מנחה' },
  { path: 'solo/:id', loadComponent: () => import('./pages/solo.page').then((m) => m.SoloPage), title: 'תרגול לבד' },
  { path: 'teacher', loadComponent: () => import('./pages/teacher.page').then((m) => m.TeacherPage), title: 'האזור שלי' },
  { path: 'teacher/quiz/:id', loadComponent: () => import('./pages/editor.page').then((m) => m.EditorPage), title: 'עריכת חידון' },
  { path: '**', redirectTo: '' },
];
