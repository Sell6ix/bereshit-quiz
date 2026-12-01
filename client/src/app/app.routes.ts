import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/join.page').then((m) => m.JoinPage), title: 'חידון בראשית' },
  { path: 'play', loadComponent: () => import('./pages/play.page').then((m) => m.PlayPage), title: 'חידון בראשית' },
  { path: 'host', loadComponent: () => import('./pages/host-setup.page').then((m) => m.HostSetupPage), title: 'הפעלת משחק' },
  { path: 'host/:pin', loadComponent: () => import('./pages/host-game.page').then((m) => m.HostGamePage), title: 'מסך מנחה' },
  { path: '**', redirectTo: '' },
];
