/**
 * Pi networking (step 5.10, ADR-047): `paho-mqtt`, `requests` and TCP `socket` on the simulated
 * network model. The Pi joins Wi-Fi when it boots; calls wait for the link like a real Pi.
 */

export const PAHO_CLIENT_PY = String.raw`
"""paho-mqtt 2.x client API for Cirku (v1 and v2 callbacks), on the built-in broker."""
import enum
import cirku

MQTTv31 = 3
MQTTv311 = 4
MQTTv5 = 5
MQTT_ERR_AGAIN = -1
MQTT_ERR_SUCCESS = 0
MQTT_ERR_NOMEM = 1
MQTT_ERR_PROTOCOL = 2
MQTT_ERR_INVAL = 3
MQTT_ERR_NO_CONN = 4
MQTT_ERR_CONN_REFUSED = 5
MQTT_ERR_NOT_FOUND = 6
MQTT_ERR_CONN_LOST = 7
MQTT_ERR_UNKNOWN = 13
CONNACK_ACCEPTED = 0
CONNACK_REFUSED_PROTOCOL_VERSION = 1
CONNACK_REFUSED_IDENTIFIER_REJECTED = 2
CONNACK_REFUSED_SERVER_UNAVAILABLE = 3
CONNACK_REFUSED_BAD_USERNAME_PASSWORD = 4
CONNACK_REFUSED_NOT_AUTHORIZED = 5


class CallbackAPIVersion(enum.Enum):
    VERSION1 = 1
    VERSION2 = 2


class ReasonCode:
    _NAMES = {0: 'Success', 1: 'Unsupported protocol version', 2: 'Client identifier not valid',
              3: 'Server unavailable', 4: 'Bad user name or password', 5: 'Not authorized',
              7: 'Unspecified error', 128: 'Unspecified error'}

    def __init__(self, value):
        self.value = value

    @property
    def is_failure(self):
        return self.value != 0

    def getName(self):
        return self._NAMES.get(self.value, 'Unspecified error')

    def __eq__(self, other):
        if isinstance(other, ReasonCode):
            return self.value == other.value
        if isinstance(other, str):
            return self.getName() == other
        return self.value == other

    def __hash__(self):
        return hash(self.value)

    def __int__(self):
        return self.value

    def __str__(self):
        return self.getName()

    __repr__ = __str__


class ConnectFlags:
    def __init__(self, session_present=False):
        self.session_present = session_present


class DisconnectFlags:
    def __init__(self, is_disconnect_packet_from_server=False):
        self.is_disconnect_packet_from_server = is_disconnect_packet_from_server


def error_string(rc):
    return {0: 'No error.', 4: 'The client is not currently connected.', 7: 'The connection was lost.'}.get(
        rc, 'Unknown error.')


def connack_string(rc):
    return {0: 'Connection Accepted.', 1: 'Connection Refused: unacceptable protocol version.',
            2: 'Connection Refused: identifier rejected.', 3: 'Connection Refused: broker unavailable.',
            4: 'Connection Refused: bad user name or password.', 5: 'Connection Refused: not authorised.'
            }.get(int(rc), 'Connection Refused: unknown reason.')


def topic_matches_sub(sub, topic):
    s, t = sub.split('/'), topic.split('/')
    if topic.startswith('$') and not sub.startswith('$'):
        return False
    for i, part in enumerate(s):
        if part == '#':
            return True
        if i >= len(t) or (part != '+' and part != t[i]):
            return False
    return len(s) == len(t)


class MQTTMessage:
    def __init__(self, mid=0, topic=b''):
        self.timestamp = 0
        self.state = 0
        self.dup = False
        self.mid = mid
        self._topic = topic
        self.payload = b''
        self.qos = 0
        self.retain = False
        self.properties = None

    @property
    def topic(self):
        return self._topic.decode('utf-8') if isinstance(self._topic, bytes) else self._topic


class MQTTMessageInfo:
    def __init__(self, mid, rc=0):
        self.mid = mid
        self.rc = rc
        self._published = rc == 0

    def wait_for_publish(self, timeout=None):
        return None

    def is_published(self):
        return self._published

    def __iter__(self):
        return iter((self.rc, self.mid))

    def __getitem__(self, i):
        return (self.rc, self.mid)[i]


class WebsocketConnectionError(OSError):
    pass


class Client:
    def __init__(self, callback_api_version=CallbackAPIVersion.VERSION1, client_id='', clean_session=None,
                 userdata=None, protocol=MQTTv311, transport='tcp', reconnect_on_failure=True,
                 manual_ack=False, **kw):
        if isinstance(callback_api_version, str):  # paho 1.x: Client("my-id")
            client_id, callback_api_version = callback_api_version, CallbackAPIVersion.VERSION1
        self._api = callback_api_version
        self._client_id = client_id or ('paho-cirku-%d' % id(self))
        self._clean = True if clean_session is None else clean_session
        self._userdata = userdata
        self._user = None
        self._password = None
        self._will = None
        self._handle = None
        self._connected = False
        self._auto_reconnect = reconnect_on_failure
        self._closed_by_user = False
        self._host = None
        self._port = 1883
        self._keepalive = 60
        self._pending = []
        self._poll_until = 0
        self._topic_callbacks = []
        self._looping = False
        self._ping_task = None
        self.on_connect = None
        self.on_connect_fail = None
        self.on_disconnect = None
        self.on_message = None
        self.on_publish = None
        self.on_subscribe = None
        self.on_unsubscribe = None
        self.on_log = None
        self.on_socket_open = None
        self.on_socket_close = None

    # ------------------------------------------------------------------ config
    def username_pw_set(self, username, password=None):
        self._user, self._password = username, password

    def will_set(self, topic, payload=None, qos=0, retain=False, properties=None):
        self._will = (topic, _bytes(payload), qos, retain)

    def will_clear(self):
        self._will = None

    def user_data_set(self, userdata):
        self._userdata = userdata

    def user_data_get(self):
        return self._userdata

    def tls_set(self, *a, **kw):
        pass

    def tls_insecure_set(self, value):
        pass

    def enable_logger(self, logger=None):
        pass

    def disable_logger(self):
        pass

    def reconnect_delay_set(self, min_delay=1, max_delay=120):
        pass

    def max_inflight_messages_set(self, inflight):
        pass

    def max_queued_messages_set(self, queue_size):
        pass

    def message_callback_add(self, sub, callback):
        self._topic_callbacks.append((sub, callback))

    def message_callback_remove(self, sub):
        self._topic_callbacks = [(s, c) for s, c in self._topic_callbacks if s != sub]

    def is_connected(self):
        return self._connected

    # ------------------------------------------------------------------ connection
    def connect(self, host, port=1883, keepalive=60, bind_address='', bind_port=0, clean_start=None,
                properties=None):
        self._host, self._port, self._keepalive = host, port, keepalive
        return self.reconnect()

    def connect_async(self, host, port=1883, keepalive=60, **kw):
        self._host, self._port, self._keepalive = host, port, keepalive

    def reconnect(self):
        self._closed_by_user = False
        if not cirku.wait_network():
            raise OSError(101, 'Network is unreachable')
        if self._handle is None:
            self._handle = cirku.call('mqtt_new')['h']
        req = dict(h=self._handle, clientId=self._client_id, host=self._host, port=self._port,
                   keepAlive=self._keepalive, cleanSession=self._clean)
        if self._user is not None:
            req['username'] = self._user
            if self._password is not None:
                req['password'] = self._password
        if self._will is not None:
            req.update(willTopic=self._will[0], willPayload=list(self._will[1]), willQos=self._will[2],
                       willRetain=self._will[3])
        self._poll_until = 0
        r = cirku.call('mqtt_connect', **req)
        rc = r.get('rc', -1)
        reason = r.get('reason', '')
        if rc < 0:
            if reason in ('refused', 'closed'):
                raise ConnectionRefusedError(111, 'Connection refused')
            if reason in ('unreachable', 'no_network', 'link_lost'):
                raise OSError(113, 'No route to host')
            if reason == 'timeout':
                raise TimeoutError('timed out')
            raise OSError(-2, 'Name or service not known' if reason == 'bad_host' else reason)
        self._connected = rc == 0
        self._pending.append(('connect', rc))
        cirku.watch_mqtt(self._handle)
        return MQTT_ERR_SUCCESS

    def disconnect(self, reasoncode=None, properties=None):
        if self._handle is None or not self._connected:
            return MQTT_ERR_NO_CONN
        self._poll_until = 0
        cirku.call('mqtt_disconnect', h=self._handle)
        self._connected = False
        self._closed_by_user = True
        self._pending.append(('disconnect', 0))
        if not self._looping:
            self._dispatch()
        return MQTT_ERR_SUCCESS

    # ------------------------------------------------------------------ messages
    def publish(self, topic, payload=None, qos=0, retain=False, properties=None):
        if not topic or '+' in topic or '#' in topic:
            raise ValueError('Invalid topic.')
        if qos not in (0, 1, 2):
            raise ValueError('Invalid QoS level.')
        if not self._connected:
            return MQTTMessageInfo(0, MQTT_ERR_NO_CONN)
        self._poll_until = 0
        r = cirku.call('mqtt_publish', h=self._handle, topic=topic, payload=list(_bytes(payload)),
                       qos=min(qos, 1), retain=bool(retain))
        if not r.get('ok'):
            return MQTTMessageInfo(0, MQTT_ERR_NO_CONN)
        mid = r.get('mid', 0)
        self._pending.append(('publish', mid))
        return MQTTMessageInfo(mid, MQTT_ERR_SUCCESS)

    def subscribe(self, topic, qos=0, options=None, properties=None):
        if isinstance(topic, tuple):
            topics = [topic]
        elif isinstance(topic, list):
            topics = [t if isinstance(t, tuple) else (t, qos) for t in topic]
        else:
            topics = [(topic, qos)]
        if not self._connected:
            return (MQTT_ERR_NO_CONN, None)
        mid = None
        granted = []
        for t, q in topics:
            self._poll_until = 0
            r = cirku.call('mqtt_subscribe', h=self._handle, filter=t, qos=min(int(q), 1))
            if not r.get('ok'):
                return (MQTT_ERR_NO_CONN, None)
            mid = r.get('mid')
            granted.append(min(int(q), 1))
        self._pending.append(('subscribe', (mid, granted)))
        return (MQTT_ERR_SUCCESS, mid)

    def unsubscribe(self, topic, properties=None):
        if not self._connected:
            return (MQTT_ERR_NO_CONN, None)
        mid = None
        for t in (topic if isinstance(topic, list) else [topic]):
            mid = cirku.call('mqtt_unsubscribe', h=self._handle, filter=t).get('mid')
        self._pending.append(('unsubscribe', mid))
        return (MQTT_ERR_SUCCESS, mid)

    # ------------------------------------------------------------------ loop
    def _poll(self):
        if self._handle is None:
            return
        # Nothing can arrive before the host's nextAt (or the end of the slice): poll once until then.
        if cirku._now_ns < self._poll_until:
            return
        r = cirku.call('mqtt_poll', h=self._handle)
        until = cirku._horizon_ns
        if r.get('nextAt') is not None and r['nextAt'] < until:
            until = r['nextAt']
        self._poll_until = until
        for m in r.get('messages', []):
            msg = MQTTMessage(0, m['topic'].encode())
            msg.payload = bytes(m['payload'])
            msg.qos = m['qos']
            msg.retain = m['retain']
            msg.timestamp = cirku.monotonic()
            self._pending.append(('message', msg))
        if r.get('lost') and self._connected:
            self._connected = False
            self._pending.append(('disconnect', MQTT_ERR_CONN_LOST))

    def _rc(self, rc):
        return ReasonCode(rc) if self._api == CallbackAPIVersion.VERSION2 else rc

    def _dispatch(self):
        v2 = self._api == CallbackAPIVersion.VERSION2
        while self._pending:
            kind, value = self._pending.pop(0)
            if kind == 'connect' and self.on_connect:
                if v2:
                    self.on_connect(self, self._userdata, ConnectFlags(False), ReasonCode(value), None)
                else:
                    self.on_connect(self, self._userdata, {'session present': 0}, value)
            elif kind == 'disconnect' and self.on_disconnect:
                if v2:
                    self.on_disconnect(self, self._userdata, DisconnectFlags(False), ReasonCode(value), None)
                else:
                    self.on_disconnect(self, self._userdata, value)
            elif kind == 'publish' and self.on_publish:
                if v2:
                    self.on_publish(self, self._userdata, value, ReasonCode(0), None)
                else:
                    self.on_publish(self, self._userdata, value)
            elif kind == 'subscribe' and self.on_subscribe:
                mid, granted = value
                if v2:
                    self.on_subscribe(self, self._userdata, mid, [ReasonCode(q) for q in granted], None)
                else:
                    self.on_subscribe(self, self._userdata, mid, tuple(granted))
            elif kind == 'unsubscribe' and self.on_unsubscribe:
                if v2:
                    self.on_unsubscribe(self, self._userdata, value, [], None)
                else:
                    self.on_unsubscribe(self, self._userdata, value)
            elif kind == 'message':
                handled = False
                for sub, cb in self._topic_callbacks:
                    if topic_matches_sub(sub, value.topic):
                        cb(self, self._userdata, value)
                        handled = True
                if not handled and self.on_message:
                    self.on_message(self, self._userdata, value)

    def _service(self):
        self._poll()
        self._dispatch()

    def loop(self, timeout=1.0, max_packets=1):
        if self._handle is None or (not self._connected and not self._pending):
            return MQTT_ERR_NO_CONN
        self._service()
        if not self._pending:
            cirku.sleep_until_event(max(0.0, float(timeout)))
            self._service()
        return MQTT_ERR_SUCCESS if self._connected else MQTT_ERR_CONN_LOST

    def loop_start(self):
        if self._looping:
            return MQTT_ERR_INVAL
        self._looping = True
        if self._host is not None and self._handle is None:
            self.reconnect()
        cirku.add_poller(self._service)

        def supervise():
            # Like paho's loop thread: after a lost connection (not disconnect()), retry every
            # second once Wi-Fi is back (reconnect_on_failure); on_connect fires again.
            while self._looping:
                if (self._auto_reconnect and not self._connected and not self._closed_by_user
                        and self._handle is not None and not self._pending
                        and cirku.wait_network(0)):
                    try:
                        self.reconnect()
                    except OSError:
                        pass
                yield 1.0

        self._ping_task = cirku.add_task(supervise())
        self._service()
        return MQTT_ERR_SUCCESS

    def loop_stop(self, force=False):
        if not self._looping:
            return MQTT_ERR_INVAL
        self._looping = False
        cirku.remove_poller(self._service)
        if self._ping_task is not None:
            cirku.cancel_task(self._ping_task)
            self._ping_task = None
        return MQTT_ERR_SUCCESS

    def loop_forever(self, timeout=1.0, retry_first_connection=False):
        if self._handle is None and self._host is not None:
            self.reconnect()
        while True:
            rc = self.loop(timeout)
            if rc != MQTT_ERR_SUCCESS:
                if not self._connected and self._pending == []:
                    # Lost: wait a second and reconnect, like paho.
                    cirku.sleep(1.0)
                    try:
                        self.reconnect()
                    except OSError:
                        pass


def _bytes(payload):
    if payload is None:
        return b''
    if isinstance(payload, (bytes, bytearray)):
        return bytes(payload)
    if isinstance(payload, str):
        return payload.encode('utf-8')
    if isinstance(payload, (int, float)):
        return str(payload).encode('ascii')
    raise TypeError('payload must be a string, bytearray, int, float or None.')
`

export const PAHO_PUBLISH_PY = String.raw`
"""paho.mqtt.publish helpers for Cirku."""
from . import client as _client


def multiple(msgs, hostname='localhost', port=1883, client_id='', keepalive=60, will=None, auth=None,
             tls=None, protocol=_client.MQTTv311, transport='tcp', proxy_args=None):
    c = _client.Client(_client.CallbackAPIVersion.VERSION2, client_id=client_id)
    if auth:
        c.username_pw_set(auth.get('username'), auth.get('password'))
    c.connect(hostname, port, keepalive)
    for m in msgs:
        if isinstance(m, dict):
            c.publish(m['topic'], m.get('payload'), m.get('qos', 0), m.get('retain', False))
        else:
            c.publish(*m)
    c.loop(0.1)
    c.disconnect()


def single(topic, payload=None, qos=0, retain=False, hostname='localhost', port=1883, client_id='',
           keepalive=60, will=None, auth=None, tls=None, protocol=_client.MQTTv311, transport='tcp',
           proxy_args=None):
    multiple([{'topic': topic, 'payload': payload, 'qos': qos, 'retain': retain}], hostname, port,
             client_id, keepalive, will, auth, tls, protocol, transport)
`

export const PAHO_SUBSCRIBE_PY = String.raw`
"""paho.mqtt.subscribe helpers for Cirku."""
from . import client as _client


def callback(callback, topics, qos=0, userdata=None, hostname='localhost', port=1883, client_id='',
             keepalive=60, will=None, auth=None, tls=None, protocol=_client.MQTTv311, transport='tcp',
             clean_session=True, proxy_args=None):
    c = _client.Client(_client.CallbackAPIVersion.VERSION2, client_id=client_id, userdata=userdata)
    c.on_message = callback
    if auth:
        c.username_pw_set(auth.get('username'), auth.get('password'))
    c.connect(hostname, port, keepalive)
    for t in (topics if isinstance(topics, list) else [topics]):
        c.subscribe(t, qos)
    c.loop_forever()


def simple(topics, qos=0, msg_count=1, retained=True, hostname='localhost', port=1883, client_id='',
           keepalive=60, will=None, auth=None, tls=None, protocol=_client.MQTTv311, transport='tcp',
           clean_session=True, proxy_args=None):
    got = []
    c = _client.Client(_client.CallbackAPIVersion.VERSION2, client_id=client_id)

    def on_message(client, userdata, msg):
        if msg.retain and not retained:
            return
        got.append(msg)

    c.on_message = on_message
    c.connect(hostname, port, keepalive)
    for t in (topics if isinstance(topics, list) else [topics]):
        c.subscribe(t, qos)
    while len(got) < msg_count:
        c.loop(1.0)
    c.disconnect()
    return got[0] if msg_count == 1 else got[:msg_count]
`

export const REQUESTS_PY = String.raw`
"""requests for Cirku: HTTP over the simulated network (the mock server is api.cirku.local)."""
import json as _json
import urllib.parse as _parse
import cirku

__version__ = '2.32.3 (Cirku)'


class RequestException(IOError):
    def __init__(self, *args, response=None, request=None):
        super().__init__(*args)
        self.response = response
        self.request = request


class ConnectionError(RequestException):
    pass


class HTTPError(RequestException):
    pass


class Timeout(RequestException):
    pass


class ConnectTimeout(ConnectionError, Timeout):
    pass


class ReadTimeout(Timeout):
    pass


class TooManyRedirects(RequestException):
    pass


class JSONDecodeError(ValueError):
    pass


class _Exceptions:
    pass


exceptions = _Exceptions()
for _e in (RequestException, ConnectionError, HTTPError, Timeout, ConnectTimeout, ReadTimeout,
           TooManyRedirects, JSONDecodeError):
    setattr(exceptions, _e.__name__, _e)


class CaseInsensitiveDict(dict):
    def __init__(self, data=None):
        super().__init__()
        self._keys = {}
        for k, v in (data or {}).items():
            self[k] = v

    def __setitem__(self, key, value):
        self._keys[key.lower()] = key
        super().__setitem__(key, value)

    def __getitem__(self, key):
        return super().__getitem__(self._keys.get(key.lower(), key))

    def __contains__(self, key):
        return key.lower() in self._keys

    def get(self, key, default=None):
        return self[key] if key in self else default


class Response:
    def __init__(self, url, status, headers, body):
        self.url = url
        self.status_code = status
        self.headers = CaseInsensitiveDict(headers)
        self.text = body
        self.content = body.encode('utf-8')
        self.encoding = 'utf-8'
        self.reason = {200: 'OK', 201: 'Created', 204: 'No Content', 400: 'Bad Request', 401: 'Unauthorized',
                       403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error'}.get(status, '')
        self.elapsed = None

    @property
    def ok(self):
        return self.status_code < 400

    def json(self, **kw):
        try:
            return _json.loads(self.text, **kw)
        except ValueError as e:
            raise JSONDecodeError(str(e))

    def raise_for_status(self):
        if self.status_code >= 400:
            kind = 'Client' if self.status_code < 500 else 'Server'
            raise HTTPError('%d %s Error: %s for url: %s' % (self.status_code, kind, self.reason, self.url),
                            response=self)

    def __bool__(self):
        return self.ok

    def __repr__(self):
        return '<Response [%d]>' % self.status_code


def request(method, url, params=None, data=None, headers=None, json=None, timeout=None, **kw):
    if params:
        query = _parse.urlencode(params, doseq=True)
        url = url + ('&' if '?' in url else '?') + query
    hdrs = dict(headers or {})
    body = ''
    if json is not None:
        body = _json.dumps(json)
        hdrs.setdefault('Content-Type', 'application/json')
    elif isinstance(data, dict):
        body = _parse.urlencode(data, doseq=True)
        hdrs.setdefault('Content-Type', 'application/x-www-form-urlencoded')
    elif isinstance(data, (bytes, bytearray)):
        body = bytes(data).decode('utf-8', 'replace')
    elif data is not None:
        body = str(data)
    if isinstance(timeout, tuple):
        timeout = sum(t for t in timeout if t)
    if not cirku.wait_network():
        raise ConnectionError('Max retries exceeded with url: %s (Network is unreachable)' % url)
    r = cirku.call('http', method=method.upper(), url=url, headers=hdrs, body=body,
                   timeoutMs=int((timeout if timeout is not None else 30) * 1000))
    if 'error' in r:
        err = r['error']
        if err == 'timeout':
            raise ReadTimeout('Read timed out. (read timeout=%s)' % timeout)
        raise ConnectionError('Max retries exceeded with url: %s (%s)' % (url, err))
    return Response(url, r['status'], r.get('headers', {}), r.get('body', ''))


def get(url, params=None, **kw):
    return request('GET', url, params=params, **kw)


def post(url, data=None, json=None, **kw):
    return request('POST', url, data=data, json=json, **kw)


def put(url, data=None, **kw):
    return request('PUT', url, data=data, **kw)


def patch(url, data=None, **kw):
    return request('PATCH', url, data=data, **kw)


def delete(url, **kw):
    return request('DELETE', url, **kw)


def head(url, **kw):
    return request('HEAD', url, **kw)


class Session:
    def __init__(self):
        self.headers = {}

    def request(self, method, url, headers=None, **kw):
        merged = dict(self.headers)
        merged.update(headers or {})
        return request(method, url, headers=merged, **kw)

    def get(self, url, **kw):
        return self.request('GET', url, **kw)

    def post(self, url, **kw):
        return self.request('POST', url, **kw)

    def close(self):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass
`

export const CIRKU_SOCKET_PY = String.raw`
"""TCP client sockets and DNS over the simulated network (replaces parts of 'socket')."""
import socket as _socket
import cirku

_real = _socket.socket


class _SimSocket:
    def __init__(self, family=_socket.AF_INET, type=_socket.SOCK_STREAM, proto=0, fileno=None):
        if type & _socket.SOCK_STREAM != _socket.SOCK_STREAM:
            raise OSError(97, 'Cirku sockets support TCP clients only')
        self.family, self.type, self.proto = family, type, proto
        self._h = None
        self._timeout = _socket.getdefaulttimeout()
        self._buf = bytearray()
        self._closed = False

    def settimeout(self, value):
        self._timeout = value

    def gettimeout(self):
        return self._timeout

    def setblocking(self, flag):
        self._timeout = None if flag else 0.0

    def setsockopt(self, *a):
        pass

    def connect(self, address):
        host, port = address
        if not cirku.wait_network():
            raise OSError(101, 'Network is unreachable')
        r = cirku.call('tcp_connect', host=host, port=int(port))
        if 'error' in r:
            if r['error'] == 'refused':
                raise ConnectionRefusedError(111, 'Connection refused')
            raise OSError(113, 'No route to host (%s)' % r['error'])
        self._h = r['h']

    def connect_ex(self, address):
        try:
            self.connect(address)
            return 0
        except OSError as e:
            return e.errno or 1

    def send(self, data):
        if self._h is None:
            raise OSError(107, 'Transport endpoint is not connected')
        r = cirku.call('tcp_send', h=self._h, data=list(bytes(data)))
        if not r.get('ok'):
            raise BrokenPipeError(32, 'Broken pipe')
        return len(data)

    def sendall(self, data):
        self.send(data)

    def recv(self, bufsize, flags=0):
        if self._h is None:
            raise OSError(107, 'Transport endpoint is not connected')
        timeout_ms = 3_600_000 if self._timeout is None else int(self._timeout * 1000)
        r = cirku.call('tcp_recv', h=self._h, max=int(bufsize), timeoutMs=timeout_ms)
        if r.get('timeout'):
            raise _socket.timeout('timed out')
        return bytes(r.get('data', []))

    def makefile(self, *a, **kw):
        raise OSError(95, 'makefile is not supported on Cirku sockets')

    def shutdown(self, how):
        pass

    def close(self):
        if self._h is not None and not self._closed:
            cirku.call('tcp_close', h=self._h)
        self._closed = True

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def _resolve(host):
    r = cirku.call('resolve', host=host)
    if not r.get('ip'):
        raise _socket.gaierror(-2, 'Name or service not known')
    return r['ip']


def gethostbyname(host):
    return _resolve(host)


def getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):
    return [(_socket.AF_INET, _socket.SOCK_STREAM, 6, '', (_resolve(host), int(port or 0)))]


def create_connection(address, timeout=None, source_address=None, **kw):
    s = _SimSocket()
    if timeout is not None:
        s.settimeout(timeout)
    s.connect(address)
    return s


def gethostname():
    return cirku.call('wifi_status').get('hostname') or 'raspberrypi'


def install():
    _socket.socket = _SimSocket
    _socket.gethostbyname = gethostbyname
    _socket.getaddrinfo = getaddrinfo
    _socket.create_connection = create_connection
    _socket.gethostname = gethostname
`
