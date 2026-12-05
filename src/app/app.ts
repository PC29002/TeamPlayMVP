import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToasterComponent } from './shared/components/toaster-component/pages/toaster-component';
import { ScreenLoaderComponent } from './shared/components/screen-loader-component/pages/screen-loader.component';

@Component({
  imports: [RouterOutlet, ToasterComponent, ScreenLoaderComponent],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly title = signal('teamp-play-mvp');
}
