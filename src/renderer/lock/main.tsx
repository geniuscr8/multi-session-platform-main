import { render } from 'preact';
import '../shared/theme.css';
import '../shared/screen.css';
import '../dashboard/styles/dashboard.css';
import { LockApp } from './LockApp.js';

const root = document.getElementById('root');
if (root !== null) {
  render(<LockApp />, root);
}
