// Built-in public client IDs for the cloud connectors. Leave a value empty and
// each user has to paste their own in Settings, as before.
//
// These are public identifiers, not secrets. Never put a client secret or app
// secret here: the page does not need one (Dropbox signs in with PKCE, Google
// Drive with Google's browser token flow).
//
// Anything the user pastes in Settings overrides the value here.
window.NOTATION_CONFIG = {
  googleClientId: "112469421531-qpm75447g4ssr7i0f6p8up652l9goj7q.apps.googleusercontent.com",
  dropboxAppKey: "79uqhb1s5gwnvwy",
};
