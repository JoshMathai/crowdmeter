#!/usr/bin/env python3
"""Receive CrowdMeter syslog messages from machines on its private VLAN."""

from socketserver import StreamRequestHandler, ThreadingTCPServer


class Receiver(StreamRequestHandler):
    def handle(self):
        source = self.client_address[0]
        if source not in {"10.34.0.10", "10.34.0.20", "10.34.0.30"}:
            return

        self.connection.settimeout(60)
        try:
            for raw in iter(lambda: self.rfile.readline(8193), b""):
                if len(raw) > 8192:
                    return
                message = raw.decode("utf-8", errors="replace").rstrip()
                clean = "".join(char for char in message if char.isprintable())
                print(f"{source} {clean}", flush=True)
        except (TimeoutError, ConnectionError):
            return


class LogServer(ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    with LogServer(("10.34.0.40", 5514), Receiver) as server:
        print("Listening on 10.34.0.40:5514", flush=True)
        server.serve_forever()
