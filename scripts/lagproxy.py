#!/usr/bin/env python3
"""Put a slow link between the client and a local shard.

    python3 scripts/lagproxy.py 2694 127.0.0.1:2594 --rtt 250 --jitter 80
    cargo run -p anima-net --bin play -- 127.0.0.1 2694 <user> <pass>

A shard on the same machine answers in under a millisecond, which hides every
mistake in how steps in flight are handled. --rtt is the round trip in ms (half is
added each way) and --jitter up to that much more, at random. Order is kept, as TCP
would. SIGUSR1 toggles a dead link: connections stay open and nothing gets through.
"""
import argparse
import asyncio
import random
import signal

args = None
dead = False


async def pump(reader, writer):
    loop = asyncio.get_running_loop()
    queue = asyncio.Queue()

    async def deliver():
        while (item := await queue.get()) is not None:
            due, data = item
            await asyncio.sleep(max(0, due - loop.time()))
            while dead:
                await asyncio.sleep(0.05)
            writer.write(data)
            await writer.drain()
        writer.close()

    task = asyncio.create_task(deliver())
    due = 0.0
    try:
        while data := await reader.read(65536):
            delay = (args.rtt / 2 + random.uniform(0, args.jitter)) / 1000
            due = max(due, loop.time() + delay)
            if len(data) == 11 and data[0] == 0x8C:
                # The login server names the game server's address. Name ours, or the
                # client would go around us.
                data = data[:1] + bytes([127, 0, 0, 1]) + args.listen.to_bytes(2, "big") + data[7:]
            queue.put_nowait((due, data))
    except ConnectionError:
        pass
    queue.put_nowait(None)
    await asyncio.gather(task, return_exceptions=True)


async def serve(reader, writer):
    host, port = args.target.rsplit(":", 1)
    try:
        up_reader, up_writer = await asyncio.open_connection(host, int(port))
    except OSError as error:
        print(f"lagproxy: {args.target}: {error}", flush=True)
        writer.close()
        return
    await asyncio.gather(pump(reader, up_writer), pump(up_reader, writer))


def toggle():
    global dead
    dead = not dead
    print("lagproxy: link", "dead" if dead else "alive", flush=True)


async def main():
    asyncio.get_running_loop().add_signal_handler(signal.SIGUSR1, toggle)
    server = await asyncio.start_server(serve, "127.0.0.1", args.listen)
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("listen", type=int)
    parser.add_argument("target")
    parser.add_argument("--rtt", type=float, default=200)
    parser.add_argument("--jitter", type=float, default=0)
    args = parser.parse_args()
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
