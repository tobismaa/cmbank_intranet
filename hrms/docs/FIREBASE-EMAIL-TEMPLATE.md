# CMBank HRIS Firebase password-reset email

Open **Authentication > Templates > Password reset > Edit** in Firebase Console.

- **Sender name:** `CMBank HRIS`
- **Subject:** `Reset your CMBank HRIS password`
- **Reply-to:** your HR support email
- **Message:** paste the contents of `firebase-password-reset-email.html`

Keep Firebase's `%LINK%`, `%EMAIL%`, and `%APP_NAME%` placeholders unchanged. Save the template, then send one test reset before resending reset messages to all migrated users.

Firebase's built-in sender supports template customization. A custom sender domain requires an email delivery service.
