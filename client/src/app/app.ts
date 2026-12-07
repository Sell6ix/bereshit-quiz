import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SocketService } from './core/socket.service';
import { SoundService } from './core/sound.service';
import { TeacherService } from './core/teacher.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
export class App {
  constructor() {
    const socket = inject(SocketService);
    // created at start-up so the very first click (e.g. "open lobby") already unlocks audio
    inject(SoundService);
    inject(TeacherService).onAuthChange = () => socket.reconnect();
  }
}
