# Restaurant dashboard

From the repository root in Windows PowerShell, run `npm.cmd ci` and `npm.cmd run dev`. Open http://127.0.0.1:5174. Use the restaurant’s access code from the local operator. The code is kept in session storage until sign-out.

Drop or choose a synthetic receipt, check its preview and select **Request rider**. The backend processes and validates the receipt locally. If the receipt requires review, the restaurant sees a preparing status and an authorized internal reviewer can correct the extraction. An approved receipt produces one Order ID. The portal defaults to Arabic RTL and supports English.
