// Everything that names the product or the company running it. A deployment changes this file only.
//   name      product name in titles, the sidebar, acts, e-mails
//   mark      one or two letters in the logo square
//   domain    the public host (APP_URL defaults to it); demo accounts use demo.<domain>
//   operator  who runs the service: shown in legal pages, e-mails and acts; empty fields are left out
//   poweredBy a "Powered by" link in footers, or null
//   whatsNew  the "What's new" panel, filled from public/whatsnew.json
export const BRAND = {
  name: "KimigaeTech IAMS",
  mark: "KT",
  domain: "iams.kimigae.tech",
  operator: {
    name: "KimigaeTech",
    legalName: "",
    taxId: "",
    country: "Georgia",
    address: "Batumi, Georgia",
    email: "kimigae.tech@gmail.com",
    site: "kimigae.tech",
  },
  poweredBy: { label: "Powered by KimigaeTech", url: "https://kimigae.tech" },
  whatsNew: true,
};

/** Name of the operator for texts: "the service operator" when none is set. */
export const operatorName = () => BRAND.operator.legalName || BRAND.operator.name || "";
