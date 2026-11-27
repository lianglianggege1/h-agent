#!/usr/bin/env python3
"""Create a mode-600 local Spring properties file; never print the API key."""
import argparse
import json
import os
from pathlib import Path
from evaluate import read_env

HERE = Path(__file__).resolve().parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--deployment-dir', type=Path, required=True)
    parser.add_argument('--user-id', type=int, required=True)
    parser.add_argument('--room-id', required=True)
    args = parser.parse_args()
    if args.user_id <= 0 or not args.room_id.startswith('!') or any(c in args.room_id for c in '\r\n\\'):
        parser.error('Use an explicit positive user ID and a Matrix room ID')
    env = read_env(args.deployment_dir / '.env.pilot')
    if env.get('WORKSPACE') != 'rescue_pilot':
        parser.error('Pilot env must use rescue_pilot workspace')
    resources = {s['file_path']: s['resource_ref'] for s in json.loads((HERE / 'sources.json').read_text())}
    # Synthetic pilot source metadata. Rules are selected by accident date, not query date.
    sources = [
        ('rescue-sop-v1.txt', 'LR-SOP-01', '跨门店事故结案与交接流程', 'v1', '2026-01-01', '2026-06-30'),
        ('rescue-sop-v2.txt', 'LR-SOP-01', '跨门店事故结案与交接流程', 'v2', '2026-07-01', ''),
        ('incident-ar-101.txt', 'AR-101', '事故 AR-101 复盘记录', 'v1', '', ''),
        ('repair-r-091.txt', 'R-091', '维修工单 R-091', 'v1', '', ''),
    ]
    values = {'rescue.knowledge.enabled': 'true', 'rescue.knowledge.base-url': 'http://127.0.0.1:9622',
              'rescue.knowledge.api-key': env['LIGHTRAG_API_KEY'], 'rescue.knowledge.workspace': 'rescue_pilot',
              'rescue.knowledge.allowed-user-ids[0]': str(args.user_id),
              'rescue.knowledge.allowed-room-ids[0]': args.room_id,
              'rescue.knowledge.timeout-millis': '30000', 'rescue.knowledge.mode': 'mix'}
    for i, (file, doc, title, version, start, end) in enumerate(sources):
        fields = {'file-path': file, 'document-id': doc, 'title': title, 'version': version,
                  'valid-from': start, 'valid-to': end, 'resource-ref': resources[file]}
        values.update({f'rescue.knowledge.sources[{i}].{k}': v for k, v in fields.items()})
    target = HERE / 'local' / 'rescue-pilot.properties'
    target.parent.mkdir(exist_ok=True)
    # Escape Unicode so both Java Properties and Spring loaders preserve source titles.
    fd = os.open(target, os.O_CREAT | os.O_TRUNC | os.O_WRONLY, 0o600)
    os.fchmod(fd, 0o600)
    with os.fdopen(fd, 'w') as f:
        f.write(''.join(k + '=' + json.dumps(v, ensure_ascii=True)[1:-1] + '\n' for k, v in values.items()))
    print('Configured pilot properties:', target)
    print('Pilot user and room grants set explicitly; credentials omitted.')


if __name__ == '__main__':
    main()
