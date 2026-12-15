import { startMailCatcher } from './lib-mail';

await startMailCatcher();
console.log('Mail catcher: SMTP on localhost:1025, inbox at http://localhost:8025');
