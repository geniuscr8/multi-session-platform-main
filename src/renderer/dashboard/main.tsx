import { render } from 'preact';
import '../shared/theme.css';
import './styles/dashboard.css';
import './styles/palette.css';
import { applyCachedTheme } from '../shared/theme.js';
import { App } from './App.js';

applyCachedTheme();

const root = document.getElementById('root');
if (root !== null) {
  render(<App />, root);
}
