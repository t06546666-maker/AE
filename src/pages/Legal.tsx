import { uiText } from '../uiText';
import { Link, useSearchParams } from 'react-router-dom';
import './legal.css';
import { useTranslation } from 'react-i18next';
import { customerLegalMalayalam, privacyMalayalam } from './legalMalayalam';

const common = [
  ['About AE', 'AE is operated by AFFILIATE INNOVATIONS PRIVATE LIMITED, Chittur, Palakkad, Kerala, India – 678101. AE provides customer discovery, rewards and merchant business tools. Merchant subscriptions are separate from customers’ purchases from shops; a merchant subscription does not charge a customer for joining AE.'],
  ['Monthly merchant subscription plans', 'The current default monthly plans are Auto – ₹199, Plus – ₹299, Automation – ₹349 and Automation Plus – ₹499. These amounts include applicable tax. Auto and Plus are available across eligible merchant categories; Automation and Automation Plus are offered only to categories enabled for AE automation, including eligible PUC and salon businesses. Available plans, benefits and prices may depend on the shop’s category and pricing area. The plan and total shown before authorisation govern that subscription.'],
  ['Plan benefits and availability', 'Review the benefits, feature permissions and any usage allowances shown for your shop before subscribing. A plan name alone does not promise unlimited messaging, reward points, advertising placements, poster designs or access to every automation service. Optional extras and top-ups require a separately displayed price and confirmation. Features not yet enabled for your shop are not included merely because they are planned.'],
  ['Accounts and acceptable use', 'Provide accurate information, keep credentials private and report suspected unauthorised use promptly. Do not create false transactions, manipulate points, impersonate others, misuse personal data or interfere with the service. Account access may be restricted to investigate misuse or protect users, with an explanation where lawful and practicable.'],
  ['Purchases and payments', 'Customers pay merchants directly. Merchants are responsible for their goods, services, pricing, receipts and applicable purchase-related obligations. AE supports account and rewards administration; it does not promise the quality or availability of merchant products. These terms do not remove statutory consumer remedies or prevent contacting AE about a platform error.'],
  ['Changes, availability and disputes', 'Features may change or be interrupted. Material changes to terms or future pricing will be communicated before taking effect. Report account or transaction errors to support with the merchant, date and transaction reference, but never send passwords. Applicable Indian law governs, without excluding mandatory consumer rights, employment rights or lawful forums. Nothing here excludes liability that cannot lawfully be excluded.'],
];
const customer = [
  ['Customer rewards', 'Reward issuance depends on a genuine eligible purchase and merchant confirmation. The current scan checkout requires a purchase of at least ₹100. For purchases of ₹100 or more, points are proportional to the eligible amount at the displayed merchant earning rate, rounded to two decimals and capped at 100 points per purchase. Other transaction paths may differ; check the displayed transaction details before confirmation.'],
  ['Redemption and QR codes', 'The current Redeem + Issue checkout deducts a fixed 100 points when the merchant confirms the transaction and requires sufficient eligible points. The discount may be a flat rupee amount or a percentage, as displayed by the merchant. 100 points do not guarantee a fixed ₹100 discount. Showing a QR alone does not deduct points. My QR defaults to Issue Only; Redeem QR defaults to Redeem + Issue for the same customer. Protect your QR and check the transaction outcome.'],
  ['Expiry and corrections', 'The customer UI describes points as expiring one year from issue. The applicable expiry and eligible balance should be checked in the transaction/account record. Points are promotional rewards, not a deposit or an automatic right to cash withdrawal. Report missing, duplicated or incorrect points to support; corrections should follow verification, not invented purchase values. A purchase dispute must be raised with the merchant, without limiting statutory rights.'],
];
const merchant = [
  ['Merchant responsibilities', 'Keep store, contact, category and location details accurate. Issue and redeem rewards only for verified transactions with the correct customer. Clearly communicate the purchase amount, earning rate, discount and final payable amount before confirming. Do not describe rewards as guaranteed cash returns.'],
  ['Direct customer payments', 'Customer purchase payments are made directly to the merchant. The merchant remains responsible for payment reconciliation, taxes, invoices and purchase complaints as applicable. Merchant subscription fees pay for AE services and are separate from money owed by customers to shops.'],
  ['Subscription payments and AutoPay', 'Subscription payments and recurring mandates are processed through Razorpay. Available payment methods, including UPI AutoPay, cards and eMandate, depend on provider, bank, device and account eligibility. Review the amount, frequency and mandate details before authorising. Opening checkout, creating a pending subscription or authorising a mandate alone does not mean a subscription payment has succeeded. Paid access begins only after AE receives verified confirmation of a successful subscription payment.'],
  ['Renewal, cancellation and plan changes', 'An authorised recurring subscription renews monthly under its agreed mandate until future renewals are stopped or the mandate ends. You may request cancellation of future renewals through the available subscription controls, your payment provider or AE support. Confirmed paid access continues until the end of the paid period. Cancelling future AutoPay does not itself refund a completed payment. Plan changes take effect at the applicable next renewal and may require a fresh mandate, particularly for UPI or eMandate. Do not assume a new plan is active until its effective date and payment are confirmed.'],
  ['Existing prices, trials and failed payments', 'An existing authorised subscription retains its agreed price unless you authorise a change. A returning merchant starting a new subscription is offered the then-current eligible price for the shop’s area. Any trial, grace period or payment deadline is shown in the account; a trial does not authorise a debit. If a payment fails, follow the account’s retry or renewal instructions. Where subscription restrictions are enabled, features may be restricted after the applicable trial, paid period or grace period ends; renewal and support remain available. An unpaid subscription does not by itself delete stored merchant records.'],
  ['Billing questions and refund requests', 'Contact AE support with your merchant name, payment date and Razorpay payment or subscription reference for an incorrect charge, duplicate payment, cancellation issue or refund request. Never send a password, card security code or UPI PIN. Requests are assessed against payment records, the service supplied and applicable law; a refund is not completed merely by closing checkout or cancelling AutoPay. Any approved refund is processed through the applicable payment provider. These terms do not exclude mandatory consumer rights.'],
  ['Customer data and credentials', 'Use customer details only for authorised service and transaction purposes. Do not copy customer information for unrelated marketing, share passwords or expose QR identifiers. Verify merchant onboarding credentials and change a temporary password when required. Report suspicious activity to AE.'],
];
const field = [
  ['Employee use', 'Field managers are employees of Affiliate Innovations. These portal terms govern authorised system use; they do not replace an employment agreement or determine salary, hours, leave, disciplinary procedures or termination rights. Employment matters remain subject to applicable law and approved company policies.'],
  ['Merchant onboarding and visits', 'Obtain accurate merchant information and permission before uploading store photographs or sharing credentials. Review business details and coordinates before submission. Record actual visits, use your own assigned login and keep merchant/customer information confidential. Submitted merchant updates require Admin review.'],
  ['Location and activity notice', 'The portal records login/logout sessions and visit check-in/out timestamps, GPS coordinates, accuracy, distance and notes for field operations and supervision. The current implementation also requests browser location while the Field Manager page is open to calculate nearby merchants; it is not native background tracking. Location may be unavailable or inaccurate. GPS is not conclusive evidence of misconduct. Employees may contact support about incorrect records or privacy concerns.'],
  ['Company policy limitations', 'KYC document requirements, territory assignment, escalation rules and other employment policies must be supplied and approved separately. Do not treat placeholder guidance in the portal as an approved employment or compliance policy.'],
];
const privacy: [string, string][] = [
  [
    "Who we are",
    "AE is operated by AFFILIATE INNOVATIONS PRIVATE LIMITED, DR No. 20, Rasheed Manzil, Vellanthara Street, Chittur Courts, Palakkad – 678101, Kerala, India. This policy explains how our app and website handle information about customers, merchants, authorised counter staff and field managers. Contact info@affiliateinnovations.co.in or +91 9025547577 for privacy questions."
  ],
  [
    "Accounts and contact information",
    "We use names, phone numbers, email addresses, account identifiers and authentication records to create and secure accounts, provide support and maintain account preferences. Merchant information includes shop names, business addresses, categories, opening hours, contact details and map coordinates. Information a shop publishes is visible to customers through shop listings and offers."
  ],
  [
    "Purchases, rewards and business records",
    "We keep purchase amounts, merchant and customer references, discounts, coupons, reward balances, payment-method and transaction-status records to provide checkout, rewards, sales reports and reconciliation. Merchant business tools may also store expenses and related financial records. Customers pay shops directly using cash or an external payment app; AE does not independently verify those payments. Razorpay processes merchant subscription payments. AE does not receive your UPI PIN or full payment-card credentials; payment providers handle those credentials. We retain relevant payment references and subscription status."
  ],
  [
    "Bookings, messages and uploaded content",
    "We process appointments, selected services and staff, shopping lists, pickup requests, shop messages, reviews, support enquiries and related names and phone numbers to deliver the requested service. Information entered for category-specific services can include vehicle or certificate references and renewal dates. Photos, videos, posters, documents and notes are stored when you or authorised staff upload them. Shop advertisements and offers may be shown to other users. Private requests and messages are shared with the intended shop and authorised staff. Do not upload another person’s information or media without permission."
  ],
  [
    "Location and field-manager attendance",
    "With location permission, customers can find nearby shops and receive location-based results. Field-manager attendance and visit check-in/out record event times, GPS coordinates, accuracy and submitted attendance selfies or visit notes. Authorised administrators can view these saved event locations for field operations and supervision. They are not a continuous live position or a travelled route. AE does not run continuous background workday location sharing. Coordinates may be inaccurate. Selfies are photographs; this feature does not perform facial recognition."
  ],
  [
    "Notifications and marketing choices",
    "Device push tokens, contact details and notification preferences are used for booking updates, account alerts, reports and other enabled notifications. With the relevant permission or recorded preference, we may send AE or participating-shop promotions by push notification or WhatsApp. You can change available notification or WhatsApp preferences, use your device notification controls, or contact support to stop optional marketing. Disabling marketing does not cancel a booking or remove records already required to provide a service."
  ],
  [
    "App activity and device storage",
    "AE records account-linked session activity, last-seen times, platform and foreground usage to operate the service, troubleshoot problems and measure first-party app usage. The app uses device or browser storage for signed-in sessions, language and other preferences. Push identifiers support delivery to your device. AE does not use the advertising identifier or link your activity across other companies’ apps and websites for targeted advertising in the current app."
  ],
  [
    "Sharing and service providers",
    "We share information needed for a requested purchase, booking, reward or service with the relevant merchant and its authorised counter staff. Authorised AE staff access records for operations, support and security. Providers include Supabase for database and authentication, Google Firebase for authentication and messaging, Google Maps for maps, Vercel for hosting, Razorpay for subscriptions, and Meta WhatsApp and email-delivery services for communications. They process the information needed for their services, potentially outside your country, under their applicable arrangements and privacy policies. Information may also be disclosed to meet legal requirements or protect users and the service."
  ],
  [
    "Retention and security",
    "We keep information for as long as needed to provide the service and address accounting, security, legal and dispute-related obligations. Different records may need different retention periods. Account deletion requests are reviewed for associated data and any records that must be retained; support will explain retained information, the reason and applicable period. AE does not promise automatic deletion after a fixed number of days. We use authentication, role-based access and protected connections, but no system can guarantee absolute security. Keep your device and credentials secure."
  ],
  [
    "Your choices and deletion requests",
    "You can update available profile settings and manage camera, photo, location and notification permissions through your device. A refused permission can prevent the related feature from working. To request access, correction, account deletion or withdrawal of optional processing, email info@affiliateinnovations.co.in with your registered phone number or email and account role. The Delete your AE account page also provides the existing email request route at safar@affiliateinnovations.co.in. We verify account ownership and explain any information we must retain. Uninstalling or signing out does not delete backend records. Do not send passwords, OTPs, UPI PINs or complete card details."
  ],
  [
    "Children",
    "AE is not directed specifically at children. A parent or guardian should supervise use where consent or supervision is required. If you believe a child has provided information without the necessary authority, contact us so we can investigate and take appropriate action."
  ],
  [
    "Policy changes and contact",
    "We may update this policy as services or data practices change. The updated policy and effective date will be available here; material changes will be communicated through an appropriate app or account notice. Privacy requests and complaints can be sent to info@affiliateinnovations.co.in or +91 9025547577 at the company address above."
  ]
];
export function LegalDetails({ type }: { type: string }) {
  const { i18n } = useTranslation();
  const ml = i18n.resolvedLanguage?.startsWith('ml');
  const content = ml && type === 'privacy' ? privacyMalayalam : ml && type === 'customer' ? customerLegalMalayalam : type === 'privacy' ? privacy : [...common, ...(type === 'merchant' ? merchant : type === 'field' ? field : customer)];
  return <article>{content.map(([title, body]) => <section key={title}><h2>{title}</h2><p>{body}</p></section>)}</article>;
}
export function Legal() {
  const [params, setParams] = useSearchParams();
  const selection = params.get('type');
  const type = ['customer', 'merchant', 'field', 'privacy'].includes(selection || '') ? selection! : window.location.pathname === '/privacy' ? "privacy" : "customer";
  const content = type === 'privacy' ? privacy : [...common, ...(type === 'merchant' ? merchant : type === 'field' ? field : customer)];
  return <main className="ae-legal"><header><Link to="/customer/login"><img src="/logo.png" alt={uiText("AE")} /></Link><h1>{uiText("Terms &amp; Privacy")}</h1><p>{uiText("Affiliate Innovations · Chittur, Palakkad, Kerala – 678101")}</p></header><aside role="note">{uiText(type === 'privacy' ? "Privacy Policy · Updated 30 December 2026 · Reading this policy does not authorise a payment or enable optional marketing." : "Terms updated 16 December 2026 · Subscription prices are monthly and include applicable tax. Reading this page does not authorise a payment or AutoPay mandate.")}</aside><nav aria-label={uiText("Legal documents")}>{[['customer', 'Customer Terms'], ['merchant', 'Merchant Terms'], ['field', 'Employee / Field Manager Terms'], ['privacy', 'Privacy Policy']].map(([value, label]) => <button key={value} aria-pressed={type === value} onClick={() => setParams({ type: value })}>{uiText(label)}</button>)}</nav><article>{content.map(([title, body]) => <section key={title}><h2>{title}</h2><p>{body}</p></section>)}</article><footer><h2>{uiText("Contact Affiliate Innovations")}</h2><a href={type === 'privacy' ? "mailto:info@affiliateinnovations.co.in" : "mailto:safar@affiliateinnovations.co.in"}>{type === 'privacy' ? "info@affiliateinnovations.co.in" : uiText("safar@affiliateinnovations.co.in")}</a><br /><a href="tel:+919025547577">+91 9025547577</a><p>{uiText(type === 'privacy' ? "AFFILIATE INNOVATIONS PRIVATE LIMITED · DR No. 20, Rasheed Manzil, Vellanthara Street, Chittur Courts, Palakkad – 678101, Kerala, India." : "AFFILIATE INNOVATIONS PRIVATE LIMITED · DR No. 20, Rasheed Manzil, Vellanthara Street, Chittur Courts, Palakkad – 678101, Kerala, India.")}</p>{type !== 'privacy' && <p>{uiText("Review reference: ")}<a href="https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa?pageTitle=Digital-Personal-Data-Protection-Rules-2025-2" target="_blank" rel="noopener noreferrer">{uiText("MeitY data-protection rules")}</a>{uiText(". Obtain advice on applicable provisions and commencement before adoption.")}</p>}</footer></main>;
}
