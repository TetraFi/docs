# Python 3.8+, standard library only. Run: python3 samples/python/quickstart.py
import hashlib
import hmac
import json
import os
import re
import secrets
import sys
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote as url_quote
from urllib.request import HTTPRedirectHandler, Request, build_opener

WRITES = ("POST", "PUT", "PATCH", "DELETE")


def sign_request(signing_secret, method, path, body=b"",
                 timestamp=None, nonce=None):
    timestamp = int(time.time()) if timestamp is None else timestamp
    write = method in WRITES
    digest = hashlib.sha256(body).hexdigest()
    lines = [str(timestamp)]
    if write:
        nonce = nonce or secrets.token_urlsafe(18)
        lines.append(nonce)
    lines += [method, path, digest]
    key = bytes.fromhex(signing_secret)
    message = "\n".join(lines).encode()
    signature = hmac.new(key, message, hashlib.sha256).hexdigest()
    headers = {"X-Timestamp": str(timestamp), "X-Signature": signature}
    if write:
        headers["X-Nonce"] = nonce
    return headers


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class ResponseError(Exception):
    pass


def compact(value):
    return json.dumps(value, separators=(",", ":"))


def required(name):
    value = os.environ.get(name)
    if not value:
        raise ValueError(f"Set {name}")
    return value


def quote_id_of(item):
    return item.get("quoteId") or item.get("marketQuoteId")


def order_body(quote, slippage_bps=None):
    # A firm quote (quoteId, q_) is ordered as it stands: no protection. A market quote
    # (marketQuoteId, mq_) gets one here: your slippageBps against its estimate, or its own
    # minReceive (maxPay on a buyAmount request). Without one, it has no price limit.
    if quote.get("quoteId"):
        return compact({"kind": "quote", "quoteId": quote["quoteId"]})
    body = {"kind": "market", "marketQuoteId": quote["marketQuoteId"]}
    if slippage_bps is None:
        slippage_bps = os.environ.get("TETRAFI_SLIPPAGE_BPS")
    if slippage_bps:
        if not re.fullmatch(r"0|[1-9][0-9]{0,3}", slippage_bps):
            raise ValueError("Slippage is 0-9999 bps.")
        body["slippageBps"] = int(slippage_bps)
    elif quote.get("minReceive"):
        body["minReceive"] = quote["minReceive"]
    elif quote.get("maxPay"):
        body["maxPay"] = quote["maxPay"]
    else:
        raise ValueError("This market quote states no bound; pass TETRAFI_SLIPPAGE_BPS.")
    return compact(body)


def record_path(quote_id):
    if not isinstance(quote_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", quote_id):
        raise ValueError("Invalid quote id.")
    return Path(f"tetrafi-order-{quote_id}.json")


def save_and_load(path, quote):
    quote_id = quote_id_of(quote)
    if not path.exists() and not path.is_symlink():
        record = {"quoteId": quote_id, "idempotencyKey": secrets.token_hex(16),
                  "exactBody": order_body(quote)}
        # Exclusive creation: a competing run cannot overwrite the first key.
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as output:
            output.write(compact(record) + "\n")
    if path.is_symlink() or not path.is_file():
        raise ValueError("Order record is not a regular file.")
    record = json.loads(path.read_text(encoding="utf-8"))
    if (record["quoteId"] != quote_id
            or not re.fullmatch(r"[a-f0-9]{32}", record["idempotencyKey"])
            or not isinstance(record["exactBody"], str)
            or quote_id_of(json.loads(record["exactBody"])) != quote_id):
        raise ValueError("Order record is unreadable or mismatched. Do not replace it with a new key.")
    return record


def check_order_answer(order, quote_id):
    if (not isinstance(order, dict)
            or not all(isinstance(order.get(key), str) and order[key]
                       for key in ("kind", "orderId", "statusUrl", "status"))
            or not order["statusUrl"].startswith("/api/v1/orders/")
            or type(order.get("terminal")) is not bool
            or quote_id_of(order) not in (None, quote_id)):
        raise ValueError("Order answer is unreadable; it is not proof that nothing was placed.")


def recovery(record, quote_id):
    print(f"""Order outcome may be unknown. Keep {record}. Do not rerun the whole script,
request a fresh quote, generate a new key, or place a fresh order to retry this trade.
Resend the saved exactBody to POST /api/v1/orders with the SAME saved idempotencyKey
and fresh signing headers. Even if replay fails, read GET /api/v1/orders/by-quote/{quote_id}.
ordered: follow statusUrl. unknown or a failed read: wait and read again, never order again.
notOrdered: retry only the saved body and key, and only while expired is false.""", file=sys.stderr)


def main():
    # region quickstart-client
    base_url = required("TETRAFI_BASE_URL")
    api_key = required("TETRAFI_API_KEY")
    signing_secret = os.environ.get("TETRAFI_SIGNING_SECRET")
    opener = build_opener(NoRedirect())

    def tetrafi(method, path, body="", extra=None):
        data = body.encode()
        headers = {"X-API-Key": api_key, "Accept": "application/json"}
        headers.update(extra or {})
        if data:
            headers["Content-Type"] = "application/json"
        if signing_secret:
            headers.update(sign_request(signing_secret, method, path, data))
        request = Request(base_url + path, data or None, headers, method=method)
        try:
            with opener.open(request, timeout=60) as response:
                return json.load(response)
        except HTTPError as error:
            with error:
                raise ResponseError(error.read().decode(errors="replace"))

    sell = os.environ.get("TETRAFI_SELL") or "USDC"
    buy = os.environ.get("TETRAFI_BUY") or "USDT"
    amount = os.environ.get("TETRAFI_AMOUNT") or "10"
    # endregion

    # region quickstart-pairs
    # Your venues' pairs; with both sides named, at most one row: SELL~BUY.
    query = (f"sellAsset={url_quote(sell, safe='')}"
             f"&buyAsset={url_quote(buy, safe='')}")
    pairs = tetrafi("GET", f"/api/v1/pairs?{query}")
    pair_id = f"{sell}~{buy}"
    pair = next((p for p in pairs["items"] if p["id"] == pair_id), None)
    if pair is None:
        # Not listed: hint says what to connect; a source still being read
        # (unreachable, notReadYet) may list it shortly.
        error = {"error": "PAIR_NOT_LISTED", "pair": pair_id,
                 "unreachable": pairs.get("unreachable") or [],
                 "hint": pairs.get("hint")}
        raise ValueError(compact(error))
    # A route of several legs has no venue; its legs name theirs.
    venues = [(route.get("venue") or {}).get("id", "composite")
              for route in pair.get("routes") or []]
    print(compact({"pair": pair["id"], "venues": venues}), file=sys.stderr)
    # endregion

    # region quickstart-price
    # The pair's books, from prices TetraFi already holds: no venue is asked
    # and no quote limit is used. A price has no id: to trade, quote it next.
    book = tetrafi("GET", f"/api/v1/prices?base={url_quote(sell, safe='')}"
                          f"&quote={url_quote(buy, safe='')}&depth=1")
    # Best bid and ask of each live source, in BUY per SELL.
    best = [{"venue": s["venue"]["id"],
             "bid": (s.get("bids") or [{}])[0].get("price"),
             "ask": (s.get("asks") or [{}])[0].get("price")}
            for s in book.get("sources") or [] if s.get("status") == "live"]
    mid = (book.get("referenceMid") or {}).get("price")
    print(compact({"mid": mid, "sources": best}), file=sys.stderr)
    # endregion

    # region quickstart-quote
    request = {"kind": "pair", "sell": {"asset": sell}, "buy": {"asset": buy},
               "sellAmount": amount}
    venues = os.environ.get("TETRAFI_VENUES")
    if venues:
        request["filters"] = {"venues": {"include": venues.split(",")}}
    quotes = tetrafi("POST", "/api/v1/quotes", compact(request))

    # Two lists, each best first: quotes (firm, quoteId q_, exact until
    # expiresAt) and marketQuotes (an estimate, marketQuoteId mq_, never
    # filled below minReceive). Take the first you can order now, firm first.
    def orderable(item):
        return (item.get("next") or {}).get("kind") == "order"
    quote = next((item for item in quotes["quotes"] if orderable(item)),
                 next((item for item in quotes["marketQuotes"]
                       if orderable(item)), None))
    if quote is None:
        sources = [{"venue": item["venue"]["id"], "offer": item.get("offer"),
                    "status": item["status"], "reason": item.get("reason")}
                   for item in quotes["sources"]]
        error = {"error": "NO_ACTIONABLE_QUOTE", "sources": sources}
        raise ValueError(compact(error))
    venue = quote["legs"][0]["venue"]
    print(compact({"id": quote_id_of(quote), "venue": venue["id"],
                   "mode": venue["integrationMode"],
                   "sell": quote["sell"]["amount"],
                   "buy": quote["buy"]["amount"],
                   "minReceive": quote.get("minReceive"),
                   "next": quote["next"]["kind"],
                   "until": quote.get("expiresAt") or quote.get("orderableUntil")}),
          file=sys.stderr)
    # endregion

    if os.environ.get("TETRAFI_PLACE_ORDER") != "1":
        print(compact({"quoteId": quote_id_of(quote), "ordered": False}))
        return

    # region quickstart-order
    # Save quote id, Idempotency-Key and exact body before sending.
    # order_body: a firm quote as it stands, a market quote with one bound.
    quote_id = quote_id_of(quote)
    record = record_path(quote_id)
    try:
        saved = save_and_load(record, quote)
        idempotency_key = saved["idempotencyKey"]
        placed = tetrafi("POST", "/api/v1/orders", saved["exactBody"],
                         {"Idempotency-Key": idempotency_key})
        check_order_answer(placed, quote_id)
    except Exception:
        recovery(record, quote_id)
        raise
    print(f"Order request saved in {record}; reuse it for every retry.",
          file=sys.stderr)
    print(compact({"kind": placed["kind"], "mode": placed.get("mode"),
                   "quoteId": quote_id_of(placed)}), file=sys.stderr)
    # endregion

    # region quickstart-status
    # terminal says whether status can still change; next says what to do.
    order = tetrafi("GET", placed["statusUrl"])
    print(compact({"kind": order["kind"], "mode": order.get("mode"),
                   "status": order["status"], "terminal": order["terminal"],
                   "filledQuantity": order.get("filledQuantity"),
                   "averagePrice": order.get("averagePrice"),
                   "next": order.get("next"),
                   "idempotencyKey": idempotency_key}))
    # endregion

    # region quickstart-trade
    # The order in your trade history (Read trades): a Basic order is a venue
    # trade, filed under its orderId. executionStatus: how it ended at the
    # venue. settlementStatus: its settlement.
    workspace_id = tetrafi("GET", "/api/v1/me")["workspaceId"]
    path = f"/api/v1/workspaces/{workspace_id}/trades/{placed['orderId']}"
    trade = tetrafi("GET", path)
    shown = ("tradeId", "kind", "executionStatus", "outputReceived",
             "settlementStatus")
    print(compact({key: trade.get(key) for key in shown}), file=sys.stderr)
    # endregion


def self_test():
    secret = bytes(range(32)).hex()
    body = b'{"kind":"market","marketQuoteId":"mq_example","minReceive":{"asset":"USDT","amount":"9.95"}}'
    path = "/api/v1/orders"
    nonce = "Ex4mpleNonce_0123456789"
    write = sign_request(secret, "POST", path, body, 1795000000, nonce)
    read = sign_request(secret, "GET", path + "?limit=5", b"", 1795000000)
    changed = sign_request(secret, "POST", path, body.replace(b"9.95", b"9.96"),
                           1795000000, nonce)
    assert write["X-Signature"] == "e4312b6ec4b1f791423d2d528ae37364e252d8afd9873401cfddeaace7ed72c0"
    assert write["X-Nonce"] == nonce
    assert read["X-Signature"] == "29c51b5c2e63a4c97526add948df624234cc531952995ebb761bd1c50be47e54"
    assert "X-Nonce" not in read
    assert changed["X-Signature"] != write["X-Signature"]
    assert order_body({"quoteId": "q_1", "expiresAt": "x"}, "50") == '{"kind":"quote","quoteId":"q_1"}'
    market = {"marketQuoteId": "mq_1", "minReceive": {"asset": "ETH", "amount": "0.0031"}}
    assert order_body(market, "") == '{"kind":"market","marketQuoteId":"mq_1","minReceive":{"asset":"ETH","amount":"0.0031"}}'
    assert order_body(market, "30") == '{"kind":"market","marketQuoteId":"mq_1","slippageBps":30}'
    try:
        order_body({"marketQuoteId": "mq_1"}, "")
    except ValueError as error:
        assert "no bound" in str(error)
    else:
        raise AssertionError("a market quote without a bound must be refused")
    print("Python quickstart: signing vectors and order bodies pass")


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        self_test()
    else:
        try:
            main()
        except Exception as error:
            print(error, file=sys.stderr)
            sys.exit(1)
