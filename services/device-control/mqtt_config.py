"""
MQTT connection settings shared by the device-control service.
"""

import os
import ssl


def _env_bool(name: str, default: bool = False) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


_raw_port = os.getenv("MQTT_BROKER_PORT")
MQTT_TLS = _env_bool("MQTT_TLS", _raw_port == "8883")
MQTT_HOST = os.getenv("MQTT_BROKER_HOST", "nghiadev.click" if MQTT_TLS else "mosquitto")
MQTT_PORT = int(_raw_port or ("8883" if MQTT_TLS else "1883"))
MQTT_USER = os.getenv("MQTT_USER", "backend_server")
MQTT_PASS = os.getenv("MQTT_PASS", "")
MQTT_TOPIC_PREFIX = os.getenv("MQTT_TOPIC_PREFIX", "cuaLot")
MQTT_TLS_CA_CERT = os.getenv("MQTT_TLS_CA_CERT") or None
MQTT_TLS_INSECURE = _env_bool("MQTT_TLS_INSECURE", False)


def mqtt_client_options() -> dict:
    options = {
        "hostname": MQTT_HOST,
        "port": MQTT_PORT,
        "username": MQTT_USER,
        "password": MQTT_PASS,
        "keepalive": 60,
    }

    if MQTT_TLS:
        context = ssl.create_default_context(cafile=MQTT_TLS_CA_CERT)
        if MQTT_TLS_INSECURE:
            raise RuntimeError(
                "MQTT_TLS_INSECURE is not supported. Set MQTT_TLS_CA_CERT to a trusted CA instead."
            )
        options["tls_context"] = context

    return options
