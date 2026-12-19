// Splash page logic (ADR-070). Rust drives it by calling window.__cirkuSplash.* with eval.
;(function () {
  var statusEl = document.getElementById('status')
  var bar = document.getElementById('bar')
  var fill = document.getElementById('fill')
  var lastError = ''
  var slowTimer = null

  function invoke(cmd, args) {
    var internals = window.__TAURI_INTERNALS__
    return internals && internals.invoke ? internals.invoke(cmd, args || {}) : Promise.resolve(null)
  }

  function status(text, progress) {
    if (lastError) return
    statusEl.textContent = text
    if (typeof progress === 'number') {
      bar.classList.add('on')
      fill.style.width = Math.round(progress * 100) + '%'
    } else {
      bar.classList.remove('on')
    }
  }

  function error(message) {
    lastError = String(message)
    clearTimeout(slowTimer)
    document.body.classList.add('failed')
    var line = lastError.split('\n')[0]
    statusEl.textContent = line.length > 70 ? line.slice(0, 69) + '…' : line
    statusEl.title = lastError
    bar.classList.remove('on')
  }

  window.__cirkuSplash = {
    status: status,
    error: error,
    fade: function () {
      document.body.classList.add('fade')
    },
  }

  document.getElementById('quit').addEventListener('click', function () {
    invoke('splash_quit')
  })
  document.getElementById('copy').addEventListener('click', function () {
    if (navigator.clipboard) navigator.clipboard.writeText(lastError)
  })

  // Never blocks: after 20 s say it is still going.
  slowTimer = setTimeout(function () {
    status('Still starting… this can take a minute the first time')
  }, 20000)

  invoke('splash_info').then(function (info) {
    if (!info) return
    document.getElementById('version').textContent = 'v' + info.version
    if (info.error) error(info.error)
    else if (info.status) status(info.status)
  })
})()
