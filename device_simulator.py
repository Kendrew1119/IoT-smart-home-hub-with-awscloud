"""
==============================================================================
Smart Home Hub – IoT Device Simulator
==============================================================================
Course : UCCD2083 Cloud Computing & Services (Feb 2026)
Purpose: Simulates 5 smart-home IoT devices by publishing random but
         realistic JSON telemetry data to an AWS IoT Core MQTT topic
         every 10 seconds.

Usage:
  1. Install the AWS IoT SDK:
       pip install AWSIoTPythonSDK
  2. Download your device certificates from the AWS IoT Core Console
     and place them in a 'certificates/' folder next to this script:
       - certificates/device.pem.crt   (Device certificate)
       - certificates/private.pem.key  (Private key)
       - certificates/AmazonRootCA1.pem (Amazon Root CA)
  3. Replace the ENDPOINT variable below with your IoT Core endpoint.
     You can find it in the AWS Console → IoT Core → Settings → Endpoint.
  4. Uncomment the MQTT client lines (marked with # >>>).
  5. Run the script:
       python device_simulator.py
==============================================================================
"""

import time
import json
import random
from datetime import datetime

# AWS IoT SDK – required for MQTT connection to AWS IoT Core
from AWSIoTPythonSDK.MQTTLib import AWSIoTMQTTClient

# ==============================================================================
# AWS IoT Core Configuration
# ==============================================================================
# IMPORTANT: Replace the ENDPOINT below with your AWS IoT Core endpoint.
#            Example: "a1b2c3d4e5f6g7-ats.iot.ap-southeast-1.amazonaws.com"
#            Find it in AWS Console → IoT Core → Settings → Device data endpoint.
import os
try:
    with open('.env') as f:
        for line in f:
            if '=' in line and not line.strip().startswith('#'):
                k, v = line.strip().split('=', 1)
                os.environ[k] = v.strip('"\'')
except FileNotFoundError:
    pass

ENDPOINT = os.environ.get("IOT_ENDPOINT", "YOUR_IOT_ENDPOINT_HERE")

# A unique client ID for this simulator session
CLIENT_ID = "SmartHomeSimulator"

# Paths to the X.509 certificates downloaded from AWS IoT Core.
# These authenticate the simulator as a registered "Thing".
PATH_TO_CERTIFICATE    = os.environ.get("PATH_TO_CERTIFICATE", "certificates/device.pem.crt")
PATH_TO_PRIVATE_KEY    = os.environ.get("PATH_TO_PRIVATE_KEY", "certificates/private.pem.key")
PATH_TO_AMAZON_ROOT_CA = os.environ.get("PATH_TO_AMAZON_ROOT_CA", "certificates/AmazonRootCA1.pem")

# The MQTT topic the simulator publishes to.
# This must match the IoT Topic Rule SQL: SELECT * FROM 'smarthome/telemetry'
TOPIC = "smarthome/telemetry"
# ==============================================================================

# Define the 5 smart-home devices that this simulator will generate data for.
# Each device has a unique id, a friendly name, and a type used by the frontend.
DEVICES = [
    {"id": "dev-001", "name": "Living Room Sensor", "type": "temperature"},
    {"id": "dev-002", "name": "Front Door Lock",    "type": "lock"},
    {"id": "dev-003", "name": "Kitchen Lights",     "type": "light"},
    {"id": "dev-004", "name": "Air Conditioner",    "type": "ac"},
    {"id": "dev-005", "name": "Speaker",            "type": "speaker"},
    {"id": "dev-006", "name": "Living Room",         "type": "temperature"},
]


def generate_telemetry(device):
    """
    Generate a single realistic telemetry payload for a given device.
    Returns a Python dict that will be serialised to JSON before publishing.
    
    The 'type' field is included so the frontend can identify the device
    category and render the correct UI control (dial, slider, toggle, etc.).
    """
    # Common fields shared by every device
    data = {
        "device_id":   device["id"],
        "device_name": device["name"],
        "type":        device["type"],                 # <-- matches frontend expectations
        "timestamp":   int(time.time() * 1000),        # epoch milliseconds
        "datetime":    datetime.now().isoformat(),
        "status":      "online",
    }

    # ---- Device-specific telemetry ----

    if device["type"] == "temperature":
        # Living Room Sensor: ambient temperature & humidity readings
        data["temperature_celsius"] = round(random.uniform(22.0, 26.0), 1)
        data["humidity_percent"]    = round(random.uniform(45.0, 55.0), 1)

    elif device["type"] == "lock":
        # Front Door Lock: usually locked (weighted random)
        data["locked"] = random.choice([True, True, True, False])

    elif device["type"] == "light":
        # Kitchen Lights: ON/OFF state with a brightness percentage
        data["state"]      = random.choice(["ON", "OFF"])
        data["brightness"] = random.randint(10, 100) if data["state"] == "ON" else 0

    elif device["type"] == "ac":
        # Air Conditioner: cooling state, target temp, plus real-time sensor data
        data["state"]            = random.choice(["COOLING", "OFF"])
        data["target_temp"]      = random.randint(18, 26) if data["state"] == "COOLING" else 24
        # BUG FIX: include current_temp & current_humidity so the frontend
        #          AC info panel can display live environmental readings.
        data["current_temp"]     = round(random.uniform(23.0, 28.0), 1)
        data["current_humidity"] = round(random.uniform(40.0, 60.0), 1)

    elif device["type"] == "speaker":
        # Smart Speaker: playing state and volume level
        data["playing"] = random.choice([True, False])
        data["volume"]  = random.randint(20, 80)

    return data


def main():
    """
    Main loop: publishes telemetry for all 5 devices every 10 seconds.
    """
    print("=" * 60)
    print("  Smart Home Hub – IoT Device Simulator")
    print("=" * 60)
    print(f"  Endpoint : {ENDPOINT}")
    print(f"  Topic    : {TOPIC}")
    print(f"  Devices  : {len(DEVICES)}")
    print("=" * 60)

    # ---- AWS IoT MQTT Client Setup ----
    myMQTTClient = AWSIoTMQTTClient(CLIENT_ID)
    myMQTTClient.configureEndpoint(ENDPOINT, 8883)
    myMQTTClient.configureCredentials(
        PATH_TO_AMAZON_ROOT_CA,
        PATH_TO_PRIVATE_KEY,
        PATH_TO_CERTIFICATE
    )
    myMQTTClient.configureAutoReconnectBackoffTime(1, 32, 20)
    myMQTTClient.configureOfflinePublishQueueing(-1)
    myMQTTClient.configureDrainingFrequency(2)
    myMQTTClient.configureConnectDisconnectTimeout(10)
    myMQTTClient.configureMQTTOperationTimeout(5)
    print("Connecting to AWS IoT Core...")
    myMQTTClient.connect()
    print("Connected!")

    try:
        while True:
            for device in DEVICES:
                payload      = generate_telemetry(device)
                json_payload = json.dumps(payload, indent=2)

                # Print to console for local debugging
                print(f"\n[TX] Publishing to '{TOPIC}':")
                print(json_payload)

                # Publish telemetry to AWS IoT Core
                myMQTTClient.publish(TOPIC, json_payload, 1)

            print("\n" + "-" * 60)
            print(f"  ... Waiting 10 seconds before next broadcast...")
            print("-" * 60)
            time.sleep(10)

    except KeyboardInterrupt:
        print("\n\n[STOP] Simulator stopped by user.")
        myMQTTClient.disconnect()


if __name__ == "__main__":
    main()
