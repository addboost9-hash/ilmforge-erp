/**
 * The step-by-step guides shown on each card of Payment Settings › Online &
 * Wallets (and in the user manual's "Online payments" chapter).
 *
 * Each guide: { title, intro, steps: [text], notes?: [text] }. Text only:
 * the card puts in the live addresses and buttons.
 */

export const OVERVIEW = [
  {
    key: 'bank',
    title: 'Bank deposit or transfer',
    who: 'Any school with a bank account',
    how: 'The challan carries the account; the parent deposits it or transfers from a bank app. The office records it in Fees › Bank Challans, one by one or by matching the bank statement.',
    cost: 'No setup. The bank\'s own charges.',
  },
  {
    key: 'wallets',
    title: 'Wallet / Raast + transaction ID',
    who: 'Any school with a JazzCash or Easypaisa wallet, or a Raast ID',
    how: 'The parent sends money to the school\'s wallet or Raast ID, then sends the transaction ID from the parent portal. The accountant checks it in the school\'s app and approves: the fee is paid with a receipt.',
    cost: 'Ready today. Only the wallet\'s own charges.',
  },
  {
    key: 'online',
    title: 'Online connection (automatic)',
    who: 'Schools with a merchant account (Daffodils ERP online only)',
    how: 'JazzCash or Easypaisa checkout, or 1Bill / Kuickpay with the challan\'s consumer number. The payment is recorded by itself, with a receipt and a WhatsApp message: nobody checks anything.',
    cost: 'A merchant account from the provider (they charge a fee per payment).',
  },
];

export const GUIDES = {
  bank: {
    title: 'How bank payments work',
    steps: [
      'Bank Settings tab: enter the school\'s bank name, account title and account number / IBAN (and a campus\'s own account, if a campus has one). Save.',
      'Fees › Bank Challans: print challans for a class or one student. Each challan has its number, the account, the months owed and the due date.',
      'The parent deposits the challan at the bank, or transfers to the IBAN from a bank app and writes the challan number as the reference.',
      'Fees › Bank Challans › Record deposits: type the challan number and amount, or upload the bank statement to match many at once. The months are paid oldest first, with a receipt.',
      'A parent who transferred from a bank app can also send the transfer\'s reference from the parent portal (Pay fee › I have paid › Bank transfer): it comes to the approval list like a wallet payment.',
    ],
  },
  wallets: {
    title: 'How wallet and Raast payments work',
    steps: [
      'Turn on the wallets the school has, on this card: the JazzCash and / or Easypaisa mobile number, and the account title exactly as the app shows it to the sender. Raast: the school\'s Raast ID (its mobile number or its IBAN).',
      'Save. The numbers now print on every challan (school and parent copies) and show in the parent portal under Fees › Pay fee.',
      'The parent sends the fee to that number from their own app, then opens the parent portal › Fees › Pay fee › "I have paid" and enters the transaction ID (TID), the amount and the date.',
      'The accountant opens Fees › Online Payments (or Accountant Portal › Online Payments). Each request shows the student, the amount, the TID and the sender\'s number.',
      'Check the TID in the school\'s own JazzCash / Easypaisa app or the bank statement. Found: press Approve (you can change the amount to what really arrived). The fee is paid, oldest month first, with a receipt and a WhatsApp message to the parent.',
      'Not found: press Reject and write the reason. The parent sees the reason in the portal and can send it again.',
    ],
    notes: [
      'The same transaction ID can pay only once: a second request with it is refused, even if typed with spaces or dashes.',
      'A parent can have at most 5 requests waiting, and cannot send more than the student owes.',
    ],
  },
  jazzcash: {
    title: 'Connect JazzCash online checkout',
    steps: [
      'Ask JazzCash Business for a merchant account for "Online Payment Gateway – Page Redirection (Hosted Checkout), version 1.1". They need the school\'s registration documents, the owner\'s CNIC and the school\'s bank account.',
      'JazzCash first gives a sandbox (test) account: a Merchant ID, a Password and an Integrity Salt. Enter them on this card and Save. The connection stays in Test mode: parents do not see it yet.',
      'In the JazzCash merchant portal, set the Return URL and the IPN URL to the two addresses shown on this card (use the copy buttons).',
      'Turn the connection on and press "Make a test payment (Rs 10)". You go to JazzCash\'s sandbox page: pay with the test wallet or card JazzCash gave you. You come back here and the card shows "Test passed". Test payments are never counted as fees.',
      'When JazzCash approves the live account, enter the live Merchant ID, Password and Integrity Salt, set the same two addresses in the live portal, press "Go Live", then make one more Rs 10 test payment with a real wallet.',
      'Done. Parents see "Pay online – JazzCash" in the parent portal. A payment is recorded by itself with a receipt; JazzCash settles the money into the school\'s bank account as agreed with them.',
    ],
    notes: [
      'A payment counts only with JazzCash\'s secure hash (made with your Integrity Salt): a forged result is ignored.',
      'A voucher the parent pays later at a shop shows as "Waiting" until JazzCash\'s payment notification (IPN) arrives.',
    ],
  },
  easypaisa: {
    title: 'Connect Easypaisa online checkout',
    steps: [
      'Ask Easypaisa (Telenor Microfinance Bank) for an Easypay merchant account with "hosted checkout" and the "Inquire Transaction" API. They need the school\'s registration documents, the owner\'s CNIC and the school\'s bank account.',
      'Easypaisa gives a test account: Store ID, Hash Key (16, 24 or 32 characters), the account number, and an API username and password for the inquiry. Enter them on this card and Save. The connection stays in Test mode.',
      'Give Easypaisa the IPN (notification) address shown on this card. The return address is sent with every payment, nothing to set for it.',
      'Turn the connection on and press "Make a test payment (Rs 10)". Pay on Easypaisa\'s test page with the test account they gave you; you come back here and the card shows "Test passed".',
      'When Easypaisa approves the live account, enter the live details, press "Go Live", and make one more Rs 10 test payment with a real Easypaisa account.',
      'Done. Parents see "Pay online – Easypaisa" in the parent portal; a payment is recorded by itself with a receipt.',
    ],
    notes: [
      'Daffodils ERP never takes Easypaisa\'s word from the browser: after every payment it asks Easypaisa itself (the Inquire Transaction API) before recording anything.',
      'A payment that shows "Waiting": open it in Fees › Online Payments and press "Ask Easypaisa again".',
    ],
  },
  biller: {
    title: 'Connect 1Bill or Kuickpay (consumer number)',
    steps: [
      'Ask the school\'s bank to register the school as a 1Bill biller with 1Link (or apply to Kuickpay directly). They give the school a biller prefix (a few digits).',
      'Enter the network, the prefix, and an API username and password (agree these with the network). Turn it on and Save. It stays in Test mode.',
      'Give the network the two addresses shown on this card: Bill Inquiry and Bill Payment.',
      'Each challan\'s consumer number is the prefix followed by the challan number. Print a challan and give its consumer number to the network for their test. In Test mode their test payment is answered but NOT recorded as a fee; the card shows "Test passed" when it arrives.',
      'Press "Go Live". From now on every challan prints its consumer number, and the parent portal shows it.',
      'Done. The parent pays from any bank app, ATM, JazzCash or Easypaisa (Bill payment › 1Bill / Kuickpay › the consumer number). The fee is recorded by itself with a receipt; the network settles the money into the school\'s bank account.',
    ],
    notes: [
      'Only the network can call these addresses: every call must carry the username and password set here.',
      'A paid or cancelled challan is refused; the same payment (authorisation ID) can never be recorded twice.',
    ],
  },
};

export const DESKTOP_NOTE = 'Online connections (JazzCash, Easypaisa checkout, 1Bill / Kuickpay) need Daffodils ERP online: the providers must reach the school\'s server from the internet, and a school computer cannot be reached. Wallets, Raast and bank challans work in the desktop app as usual.';
