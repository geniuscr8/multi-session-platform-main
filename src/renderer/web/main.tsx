import { createWebApi } from './api.js';

/** Install the in-browser Api before mounting the shared dashboard. */
window.api = createWebApi();

void import('../dashboard/main.js');
