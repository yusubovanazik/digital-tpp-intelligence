"""Publish authorized telemetry JSONL; never generates station measurements."""
import argparse,json,os
import paho.mqtt.client as mqtt
from platform_io import validate_record

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('jsonl');parser.add_argument('--host',default='localhost');parser.add_argument('--port',type=int,default=1883)
    args=parser.parse_args()
    with open(args.jsonl,encoding='utf8') as f: rows=[validate_record(json.loads(s)) for s in f if s.strip()]
    client=mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    client.connect(args.host,args.port,60);client.loop_start()
    try:
        for row in rows:
            p=client.publish('tpp/telemetry/'+row['asset_id'],json.dumps(row),qos=1);p.wait_for_publish(timeout=10)
            if not p.is_published(): raise TimeoutError('MQTT PUBACK timeout')
        print(f'Published {len(rows)} records; verify Ditto and Influx before treating as delivered.')
    finally:client.disconnect();client.loop_stop()

if __name__=='__main__':main()
