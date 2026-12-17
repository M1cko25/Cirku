/**
 * `cirku`: the Python side of the Pi guest (ADR-047). Every hardware or network action is a
 * system call to the simulation (`call`), and `sleep` is where simulated time passes, where
 * GPIO edge callbacks, background tasks (gpiozero `blink`, paho `loop_start`) and MQTT
 * deliveries run. There are no threads: work that a real library does in a background thread
 * runs whenever the program sleeps or waits, as it would on a single core.
 */
export const CIRKU_INIT_PY = String.raw`
import json as _json
import _cirku

# Unix time of simulated t = 0 (2026-01-01 00:00 UTC), so runs are reproducible.
EPOCH_S = 1767225600

_now_ns = 0
_horizon_ns = 0    # end of the current slice (the host sends it with every reply)
_pin_cache = {}    # pin -> (level, valid until ns): reads the host said cannot change before then
_tasks = []        # [due_ns, seq, generator]
_task_seq = 0
_watch = {}        # pin -> {'level', 'edges': [(edge, callback, bounce_ns, channel)], 'last_ns', 'detected'}
_mqtt_handles = set()
_pollers = []      # functions run after every wake-up (paho loop_start)
_dispatching = False


class SimError(OSError):
    pass


def call(op, **kw):
    global _now_ns, _horizon_ns
    kw['op'] = op
    if op == 'gpio_write' or op == 'gpio_mode':
        _pin_cache.clear()
    reply = _json.loads(_cirku.call(_json.dumps(kw)))
    if 'now' in reply:
        _now_ns = reply['now']
    if 'horizon' in reply:
        _horizon_ns = reply['horizon']
    return reply


def read_pin_cached(pin):
    """gpio_read, reused until the host's until-hint (next scheduled edge) or the end of the slice."""
    hit = _pin_cache.get(pin)
    if hit is not None and _now_ns < hit[1]:
        return hit[0]
    r = call('gpio_read', pin=pin)
    until = _horizon_ns
    if r.get('until') is not None and r['until'] < until:
        until = r['until']
    _pin_cache[pin] = (r['value'], until)
    return r['value']


def now_ns():
    return call('now')['ns']


def monotonic():
    return now_ns() / 1e9


def time_s():
    return EPOCH_S + now_ns() / 1e9


def _edge_matches(edge, level):
    return edge == 'both' or (edge == 'rising' and level == 1) or (edge == 'falling' and level == 0)


def watch(pin, edge, callback, bounce_ms=None, channel=None):
    """Calls callback(channel) when pin sees edge ('rising', 'falling', 'both')."""
    w = _watch.get(pin)
    if w is None:
        w = {'level': call('gpio_read', pin=pin)['value'], 'edges': [], 'last_ns': None, 'detected': False}
        _watch[pin] = w
    bounce_ns = int((bounce_ms or 0) * 1_000_000)
    w['edges'].append((edge, callback, bounce_ns, pin if channel is None else channel))


def unwatch(pin, callback=None):
    w = _watch.get(pin)
    if w is None:
        return
    if callback is None:
        del _watch[pin]
    else:
        w['edges'] = [e for e in w['edges'] if e[1] is not callback]
        if not w['edges']:
            del _watch[pin]


def detected(pin):
    w = _watch.get(pin)
    if not w or not w['detected']:
        return False
    w['detected'] = False
    return True


def check_edges():
    """Reads watched pins and runs callbacks for edges since the last check."""
    for pin, w in list(_watch.items()):
        level = read_pin_cached(pin)
        if level == w['level']:
            continue
        w['level'] = level
        for edge, callback, bounce_ns, channel in list(w['edges']):
            if not _edge_matches(edge, level):
                continue
            if bounce_ns and w['last_ns'] is not None and _now_ns - w['last_ns'] < bounce_ns:
                continue
            w['last_ns'] = _now_ns
            w['detected'] = True
            if callback is not None:
                callback(channel)


def add_task(generator, delay_s=0.0):
    """Runs a generator as a background task; it yields the seconds to wait before resuming."""
    global _task_seq
    _task_seq += 1
    task = [now_ns() + int(delay_s * 1e9), _task_seq, generator]
    _tasks.append(task)
    return task


def cancel_task(task):
    if task in _tasks:
        _tasks.remove(task)


def add_poller(fn):
    if fn not in _pollers:
        _pollers.append(fn)


def remove_poller(fn):
    if fn in _pollers:
        _pollers.remove(fn)


def watch_mqtt(handle):
    _mqtt_handles.add(handle)


def unwatch_mqtt(handle):
    _mqtt_handles.discard(handle)


def _dispatch():
    global _dispatching
    if _dispatching:
        return
    _dispatching = True
    try:
        check_edges()
        for fn in list(_pollers):
            fn()
        due = sorted((t for t in _tasks if t[0] <= _now_ns), key=lambda t: (t[0], t[1]))
        for task in due:
            if task not in _tasks:
                continue
            try:
                delay = next(task[2])
                # At least 1 us, so a task cannot stop simulated time.
                task[0] = _now_ns + max(1000, int(float(delay or 0) * 1e9))
            except StopIteration:
                _tasks.remove(task)
    finally:
        _dispatching = False


def sleep(seconds):
    """Lets simulated time pass; callbacks and background work run meanwhile."""
    seconds = float(seconds)
    if seconds < 0:
        raise ValueError('sleep length must be non-negative')
    end = now_ns() + int(seconds * 1e9)
    _dispatch()
    while True:
        until = end
        if _tasks and not _dispatching:
            until = min(until, min(t[0] for t in _tasks))
        remaining = until - _now_ns
        if remaining > 0 or until == end:
            call('sleep', ns=max(0, remaining),
                 watch=list(_watch) if not _dispatching else [],
                 mqtt=list(_mqtt_handles) if not _dispatching else [])
        _dispatch()
        if _now_ns >= end:
            return


def sleep_forever():
    """signal.pause(): wait for callbacks until the simulation stops."""
    while True:
        sleep(3600)


def wait_for(predicate, timeout=None):
    """Sleeps until predicate() is true (checked on every wake-up); False on timeout."""
    end = None if timeout is None else now_ns() + int(float(timeout) * 1e9)
    while not predicate():
        if end is not None and _now_ns >= end:
            return False
        step = 3600.0 if end is None else max(0.0, (end - _now_ns) / 1e9)
        sleep_until_event(step)
    return True


def sleep_until_event(max_s):
    """Sleeps until a watched pin changes, an MQTT message arrives or max_s passes."""
    if _dispatching:
        call('sleep', ns=int(max_s * 1e9))
        return
    call('sleep', ns=int(max_s * 1e9), watch=list(_watch), mqtt=list(_mqtt_handles))
    _dispatch()


def wait_network(timeout_s=15.0):
    r = call('wait_network', timeoutMs=int(timeout_s * 1000))
    return r.get('status') == 'connected'
`

/** Runs the user's program like `python3 main.py` and reports how it ended. */
export const CIRKU_RUNNER_PY = String.raw`
import sys, traceback
import cirku


def run(source, filename='main.py'):
    scope = {'__name__': '__main__', '__file__': filename, '__builtins__': __builtins__}
    try:
        code = compile(source, filename, 'exec')
        exec(code, scope)
        return 0, ''
    except SystemExit as e:
        code = e.code
        if code is None:
            return 0, ''
        if isinstance(code, int):
            return code, ''
        print(code, file=sys.stderr)
        return 1, str(code)
    except BaseException as e:
        tb = traceback.format_exception(type(e), e, e.__traceback__)
        # Hide the runner's own frame.
        text = ''.join(t for t in tb if 'cirku/_runner.py' not in t)
        sys.stderr.write(text)
        return 1, ''.join(traceback.format_exception_only(type(e), e)).strip()
`

/** Run before the user's program: deterministic time, sleep and randomness. */
export const CIRKU_BOOT_PY = String.raw`
import sys, time, random, signal
import cirku
import cirku_socket

time.sleep = cirku.sleep
time.time = cirku.time_s
time.time_ns = lambda: cirku.EPOCH_S * 1_000_000_000 + cirku.now_ns()
time.monotonic = cirku.monotonic
time.monotonic_ns = cirku.now_ns
time.perf_counter = cirku.monotonic
time.perf_counter_ns = cirku.now_ns
signal.pause = cirku.sleep_forever
cirku_socket.install()
random.seed(CIRKU_SEED)
`
