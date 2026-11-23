import { Routes } from '@angular/router';
import { PreviewerComponent } from './previewer/previewer.component';

export const routes: Routes = [
  { path: '', component: PreviewerComponent },
  { path: '**', redirectTo: '' },
];
