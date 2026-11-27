"""TLS trust: verify outbound HTTPS against the operating system's trust store."""

import ssl
from functools import cache

import truststore


@cache
def system_ssl_context():
    return truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
