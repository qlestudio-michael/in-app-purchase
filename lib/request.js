'use strict';

/* global fetch, Headers, AbortSignal */

// The parts of the `request` module this library used, on top of built-in fetch.

// `requestDefaults` options that can be honoured. Anything else (proxy, ca,
// strictSSL, ...) throws instead of being silently ignored.
var SUPPORTED_DEFAULTS = ['headers', 'timeout'];

module.exports = create({});

function create(defaults) {
    function request(options, cb) {
        send(options, null, defaults, cb);
    }
    request.get = function (options, cb) {
        send(options, 'GET', defaults, cb);
    };
    request.post = function (options, cb) {
        send(options, 'POST', defaults, cb);
    };
    request.defaults = function (more) {
        Object.keys(more || {}).forEach(function (key) {
            if (SUPPORTED_DEFAULTS.indexOf(key) === -1) {
                throw new Error('unsupported requestDefaults option: ' + key);
            }
        });
        return create(Object.assign({}, defaults, more));
    };
    return request;
}

function send(options, method, defaults, cb) {
    if (typeof options === 'string') {
        options = { url: options };
    }
    method = method || options.method || 'GET';

    var headers = new Headers(Object.assign({}, defaults.headers, options.headers));
    var body = options.body;

    if (options.form) {
        body = Object.keys(options.form).filter(function (key) {
            return options.form[key] !== undefined;
        }).map(function (key) {
            var value = options.form[key] === null ? '' : options.form[key];
            return encodeURIComponent(key) + '=' + encodeURIComponent(value);
        }).join('&');
        headers.set('content-type', 'application/x-www-form-urlencoded');
    }
    if (options.json) {
        if (!headers.has('accept')) {
            headers.set('accept', 'application/json');
        }
        if (body !== undefined && typeof body !== 'string') {
            body = JSON.stringify(body);
            if (!headers.has('content-type')) {
                headers.set('content-type', 'application/json');
            }
        }
    }

    var init = {
        method: method,
        headers: headers,
        // a Buffer stops fetch from adding its own text/plain content type
        body: body === undefined ? undefined : Buffer.from(body),
        // like `request`, only reads follow redirects
        redirect: method === 'GET' || method === 'HEAD' ? 'follow' : 'manual'
    };
    var timeout = options.timeout || defaults.timeout;

    // the callback runs outside the promise chain, so that an exception thrown
    // by it is not caught here and reported as a second, failed, response
    new Promise(function (resolve) {
        if (timeout) {
            init.signal = AbortSignal.timeout(timeout);
        }
        resolve(fetch(options.url || options.uri, init));
    }).then(function (res) {
        return res.arrayBuffer().then(function (data) {
            var buffer = Buffer.from(data);
            var parsed = options.encoding === null ? buffer : buffer.toString('utf8');
            if (options.json) {
                try {
                    parsed = JSON.parse(parsed);
                } catch (e) {
                    // not JSON: hand back the raw body
                }
            }
            return {
                statusCode: res.status,
                headers: Object.fromEntries(res.headers),
                body: parsed
            };
        });
    }).then(function (response) {
        process.nextTick(cb, null, response, response.body);
    }, function (error) {
        if (error.name === 'TimeoutError') {
            error = new Error('ETIMEDOUT');
            error.code = 'ETIMEDOUT';
        }
        // fetch wraps network errors in "TypeError: fetch failed"
        process.nextTick(cb, error.cause || error);
    });
}
