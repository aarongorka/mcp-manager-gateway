import ssl

import truststore

from mcp_manager.outbound import DEFAULTS, build_client
from mcp_manager.tls import system_ssl_context


def test_system_context_uses_truststore():
    context = system_ssl_context()
    assert isinstance(context, truststore.SSLContext)
    assert context.verify_mode == ssl.CERT_REQUIRED


async def test_default_verification_uses_system_trust():
    client = build_client(DEFAULTS, "https://example.test/")
    try:
        assert client._transport._pool._ssl_context is system_ssl_context()
    finally:
        await client.aclose()


async def test_explicit_insecure_verify_is_not_replaced():
    client = build_client(DEFAULTS, "https://example.test/", verify=False)
    try:
        assert client._transport._pool._ssl_context is not system_ssl_context()
    finally:
        await client.aclose()
