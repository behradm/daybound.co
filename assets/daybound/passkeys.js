// Passkeys in the browser (pt8): "Sign in with passkey" and browser autofill
// on the sign-in page, "Add a passkey" in Settings → Account.
//
// Uses SimpleWebAuthn's browser bundle (vendor/simplewebauthn-browser.umd.min.js,
// loaded first; it defines window.SimpleWebAuthnBrowser). Each ceremony:
// POST …/options for the challenge (JSON), let the browser ask for Face ID,
// a fingerprint or the device PIN, put its answer in the form's hidden
// `response` field, and submit the form — the server answers with a normal
// page. The server checks everything; nothing here is trusted.
;(function () {
  'use strict'
  var W = window.SimpleWebAuthnBrowser
  if (!W || !W.browserSupportsWebAuthn()) return

  function show(el) { if (el) el.hidden = false }
  function hide(el) { if (el) el.hidden = true }

  // The options request. Its JSON error, when there is one, is already
  // written for people.
  function options(url, body) {
    return fetch(url, {
      method: 'POST',
      body: body,
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    }).then(function (res) {
      return res.json().catch(function () { return null }).then(function (data) {
        if (!res.ok || !data) throw new Error((data && data.error) || 'Something went wrong. Reload the page and try again.')
        return data
      })
    })
  }

  // A browser error in plain words. Cancelling the prompt is not an error.
  function say(err, cancelled) {
    if (!err) return 'Something went wrong. Try again.'
    if (err.name === 'AbortError') return ''
    if (err.name === 'NotAllowedError') return cancelled
    if (err.name === 'InvalidStateError') return 'This device already has a passkey for your account.'
    return err.message || 'Something went wrong. Try again.'
  }

  // ---- Sign-in page ---------------------------------------------------------
  var signin = document.querySelector('form[data-passkey-signin]')
  if (signin) {
    var start = signin.querySelector('[data-passkey-start]')
    var signinError = signin.querySelector('[data-passkey-error]')
    show(signin)

    var authenticate = function (autofill) {
      return options('/auth/passkey/options', new FormData()).then(function (optionsJSON) {
        return W.startAuthentication({ optionsJSON: optionsJSON, useBrowserAutofill: autofill })
      }).then(function (answer) {
        signin.elements.namedItem('response').value = JSON.stringify(answer)
        signin.submit()
      })
    }

    start.addEventListener('click', function () {
      hide(signinError)
      start.disabled = true
      // Starting this ceremony cancels the autofill one (SimpleWebAuthn
      // aborts it), which is why that one's AbortError is ignored below.
      authenticate(false).catch(function (err) {
        start.disabled = false
        var message = say(err, 'No passkey was used. Try again, or use the email link.')
        if (message) { signinError.textContent = message; show(signinError) }
      })
    })

    // Browser autofill: saved passkeys appear in the email field's suggestions.
    W.browserSupportsWebAuthnAutofill().then(function (ok) {
      if (ok) authenticate(true).catch(function () {})
    })
  }

  // ---- Settings → Account ---------------------------------------------------
  var register = document.querySelector('form[data-passkey-register]')
  if (register) {
    var registerError = register.querySelector('[data-passkey-error]')
    var button = register.querySelector('button[type=submit]')
    hide(document.querySelector('[data-passkey-unsupported]'))
    show(register)

    register.addEventListener('submit', function (event) {
      if (register.elements.namedItem('response').value) return
      event.preventDefault()
      hide(registerError)
      button.disabled = true
      var body = new FormData()
      body.append('csrf', register.elements.namedItem('csrf').value)
      options('/dashboard/settings/passkeys/options', body).then(function (optionsJSON) {
        return W.startRegistration({ optionsJSON: optionsJSON })
      }).then(function (answer) {
        register.elements.namedItem('response').value = JSON.stringify(answer)
        register.submit()
      }).catch(function (err) {
        button.disabled = false
        var message = say(err, 'No passkey was created.')
        if (message) { registerError.textContent = message; show(registerError) }
      })
    })
  }
})()
