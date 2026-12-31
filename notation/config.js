// Built-in public identifiers for the cloud connectors. Leave a value empty and
// each user has to paste their own in Settings, as before.
//
// These are public identifiers, not secrets. Never put a client secret or app
// secret here: the page does not need one (Dropbox signs in with PKCE, Google
// Drive with Google's browser token flow).
//
// Google's file picker also wants an API key and the Cloud project number (its
// "app ID"). Those are public identifiers too: the key works only from this site
// and docs.google.com, and only for the Picker and Drive APIs. They belong to the
// same project as googleClientId, so they are used only with that client ID.
//
// Anything the user pastes in Settings overrides the value here.
window.NOTATION_CONFIG = {
  googleClientId: "112469421531-qpm75447g4ssr7i0f6p8up652l9goj7q.apps.googleusercontent.com",
  googleApiKey: "AIzaSyBse_ISdgPQFJVbG7kQkIRwMHf-g8lwhTg",
  googleAppId: "112469421531",
  dropboxAppKey: "79uqhb1s5gwnvwy",
};
