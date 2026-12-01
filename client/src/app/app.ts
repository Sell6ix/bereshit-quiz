import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SocketService } from './core/socket.service';
import { TeacherService } from './core/teacher.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
export class App {
  constructor() {
    const socket = inject(SocketService);
    inject(TeacherService).onAuthChange = () => socket.reconnect();
  }
}
