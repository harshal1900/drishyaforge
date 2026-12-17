// Gmail notification (users.messages.send, scope gmail.send). Sends only to the one address the owner set.
import {gated} from './gate.mjs';

export const mime = ({to, subject, text}) => {
  if (!/^[^\s<>,;:"]+@[^\s<>,;:"]+\.[^\s<>,;:"]+$/.test(to ?? '')) throw new Error('The notification address is not a single email address');
  const encodedSubject = `=?UTF-8?B?${Buffer.from(subject.replace(/[\r\n]+/g, ' ')).toString('base64')}?=`;
  const body = Buffer.from(text).toString('base64').replace(/.{76}/g, '$&\r\n');
  return `To: ${to}\r\nSubject: ${encodedSubject}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${body}\r\n`;
};

export const createGmailNotifier = ({transport, gate, accessToken, to}) => {
  const post = gated(gate, transport);
  return {
    // One attempt only. A missing answer may mean the mail was sent, and a repeat would only add noise.
    send: async ({subject, text}) => {
      const res = await post({method: 'POST', url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
        headers: {authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json'},
        body: JSON.stringify({raw: Buffer.from(mime({to, subject, text})).toString('base64url')})});
      if (res.status !== 200) throw new Error(`Gmail answered ${res.status}`);
    },
  };
};
