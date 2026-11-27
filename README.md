# Vehicle Bay

A booking website for a car washing bay. Customers register their car, request a wash, and follow its progress until it's ready for pickup.

**Live site:** https://yahyaabdulgafar21-rgb.github.io/vehicle-bay/

## Why I built it

Many washing bays log jobs on paper and some go as far as not recording at all. This project replaces that with a simple system where the customer enters the details and the bay can see what's been asked for.

## What it does

- **Register a car** with its plate number, vehicle type, colour and an optional phone number or email for updates.
- **Log in with a code.** The code is the plate number followed by VB.
- **Guest wash** for a car you don't own. It's a one-time wash and nothing is saved.
- **Request a wash** by choosing a service, or picking a custom combination of parts.
- **Add a note** for the washer, such as a scratch to be careful around.
- **Choose how to pay:** cash at the bay or Mobile Money.
- **See the total** and a summary of your selection before you submit.
- **Follow your wash** through its stages until it's ready.
- **Save preferences** so repeat washes are quicker to request.
- **Print a bill** as a PDF for cash payments.

## Built with

- HTML
- CSS
- JavaScript (no framework)
- jsPDF, to generate the PDF bill
- GitHub Pages, for hosting

## Files

- index.html: the page structure
- style.css: the design
- script.js: the logic (login, requests, pricing, bills)

## Known limitations

This is a front-end demo. Data is saved in the browser on the device being used, so it isn't shared between devices, and clearing browser data removes it. Notifications need a separate service to be connected. A shared database is the next step so customers and the washer can see the same information.

## Roadmap

- Shared database so the bay can see all requests on one screen
- Staff view for updating the stage of each wash
- Working notifications by SMS or email
- Daily and weekly reports

## Author

Built by Abdul-Gafar, a Computer Science (Cybersecurity Option) student at GCTU, Ghana.
