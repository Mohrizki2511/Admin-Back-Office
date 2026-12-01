import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFirebaseConfigInput } from './firebaseConfig';

test('parseFirebaseConfigInput parses Firebase Console JS snippet verbatim', () => {
  const snippet = `
    // Your web app's Firebase configuration
    const firebaseConfig = {
      apiKey: "AIzaSyDHSLcoKL4cIx0_Gg7TkZ8dO_IIeFqDY8E",
      authDomain: "kasirpro-pos-a8570.firebaseapp.com",
      projectId: "kasirpro-pos-a8570",
      storageBucket: "kasirpro-pos-a8570.firebasestorage.app",
      messagingSenderId: "546453696632",
      appId: "1:546453696632:web:f638e5604dc8c68fb33d8d",
      measurementId: "G-VYR1WCBSL8"
    };
  `;

  const parsed = parseFirebaseConfigInput(snippet);
  assert.equal(parsed.config.projectId, 'kasirpro-pos-a8570');
  assert.equal(parsed.config.apiKey, 'AIzaSyDHSLcoKL4cIx0_Gg7TkZ8dO_IIeFqDY8E');
  assert.equal(parsed.config.appId, '1:546453696632:web:f638e5604dc8c68fb33d8d');
  assert.equal(parsed.config.messagingSenderId, '546453696632');
});
