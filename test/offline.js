/* global before, after */
// no network: fetch is replaced
var assert = require('assert');
var crypto = require('crypto');
var SignedXml = require('xml-crypto').SignedXml;

describe('#### Offline ####', function () {

    var realFetch = global.fetch;
    var keys = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });
    var replies = [];
    var sent = [];

    before(function () {
        global.fetch = function (url, init) {
            sent.push({ url: url, method: init.method, body: String(init.body) });
            var reply = replies.shift();
            return Promise.resolve(new Response(reply.body, { status: reply.status || 200 }));
        };
    });

    after(function () {
        global.fetch = realFetch;
    });

    function windowsReceipt() {
        var sig = new SignedXml({
            privateKey: keys.privateKey,
            signatureAlgorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
            canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#'
        });
        sig.addReference({
            xpath: '/*',
            digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256',
            transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature'],
            isEmptyUri: true
        });
        sig.computeSignature('<Receipt CertificateId="abc"><AppReceipt Id="a"/><ProductReceipt Id="t1" ProductId="p1"/></Receipt>');
        // Microsoft receipts arrive indented, but are signed without the whitespace
        return sig.getSignedXml().replace(/></g, '>\r\n\t<');
    }

    function validateWindows(receipt) {
        var iap = require('../');
        iap.config({});
        replies = [{ body: keys.publicKey }];
        return iap.validate(iap.WINDOWS, receipt).then(function (response) {
            return [iap.isValidated(response), iap.getPurchaseData(response)];
        });
    }

    it('validates an indented, signed windows receipt', function () {
        return validateWindows(windowsReceipt()).then(function (result) {
            assert.strictEqual(result[0], true);
            assert.strictEqual(result[1][0].transactionId, 't1');
        });
    });

    it('does not validate a tampered windows receipt', function () {
        return validateWindows(windowsReceipt().replace('p1', 'p2')).then(function (result) {
            assert.strictEqual(result[0], false);
        });
    });

    it('validates google with a service account', function () {
        var iap = require('../');
        iap.reset();
        iap.config({ googleServiceAccount: { clientEmail: 'a@b.c', privateKey: keys.privateKey } });
        replies = [
            { body: '{"access_token":"AT"}' },
            { body: '{"orderId":"o1","purchaseTime":"1","purchaseState":0}' }
        ];
        sent = [];
        var receipt = { packageName: 'com.x', productId: 'p', purchaseToken: 'a/b' };
        return iap.validate(iap.GOOGLE, receipt).then(function (response) {
            assert.strictEqual(iap.isValidated(response), true);
            assert.strictEqual(iap.getPurchaseData(response)[0].transactionId, 'o1');
            assert(sent[0].body.indexOf('grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=') === 0);
            assert.strictEqual(sent[1].url, 'https://www.googleapis.com/androidpublisher/v3/applications/com.x/purchases/products/p/tokens/a%2Fb?access_token=AT');
        });
    });

});
