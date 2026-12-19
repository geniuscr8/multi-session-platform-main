import { render } from 'preact';
import '../shared/theme.css';
import '../shared/screen.css';
import '../dashboard/styles/dashboard.css';
import { SetupApp } from './SetupApp.js';

const root = document.getElementById('root');
if (root !== null) {
  render(<SetupApp />, root);
}
