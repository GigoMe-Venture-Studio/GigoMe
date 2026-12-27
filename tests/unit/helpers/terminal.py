# Runs a command in a pseudo-terminal for tests/unit/backup-scripts.test.mjs:
# types the answers when their question appears, and presses Ctrl+C (or sends
# another signal) at a given moment. Reads what to do as JSON from stdin,
# writes {"code", "screen"} as JSON.
import json
import os
import pty
import select
import signal
import sys
import time

job = json.load(sys.stdin)
answers = list(job.get('answers', []))
stop = job.get('stop')  # {"after": text on the screen, "signal": "INT"}
pid, terminal = pty.fork()
if pid == 0:
    os.chdir(job['cwd'])
    os.execvpe(job['command'][0], job['command'], job['env'])

screen, seen, end = b'', 0, time.time() + 25
while time.time() < end:
    if select.select([terminal], [], [], 0.05)[0]:
        try:
            chunk = os.read(terminal, 65536)
        except OSError:  # Linux: the other side closed
            chunk = b''
        if not chunk:
            break
        screen += chunk
    if stop and stop['after'].encode() in screen:
        time.sleep(0.25)
        if stop['signal'] == 'INT':
            os.write(terminal, b'\x03')  # Ctrl+C: to the whole foreground group
        else:
            os.killpg(os.getpgid(pid), getattr(signal, 'SIG' + stop['signal']))
        stop, answers = None, []
    if answers and answers[0][0].encode() in screen[seen:]:
        question, answer = answers.pop(0)
        seen = screen.index(question.encode(), seen) + len(question.encode())
        time.sleep(0.05)
        os.write(terminal, answer.encode() + b'\n')
else:
    os.kill(pid, signal.SIGKILL)
    screen += b'\n[the test gave up waiting]'
code = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
json.dump({'code': code, 'screen': screen.decode('utf-8', 'replace').replace('\r\n', '\n')}, sys.stdout)
