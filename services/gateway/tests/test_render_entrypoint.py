import pytest

from scripts.render_entrypoint import (
    deployment_plan,
    deployment_port,
    forwarded_allowlist,
    start_internal_services,
)


@pytest.mark.parametrize("value", ["", "zero", "0", "65536", "8001", "8002", "8003"])
def test_render_entrypoint_rejects_invalid_or_reserved_public_port(value):
    with pytest.raises(ValueError):
        deployment_port({"PORT": value})


def test_render_entrypoint_uses_platform_port_and_loopback_for_internal_services():
    plan = deployment_plan(deployment_port({"PORT": "10000"}))
    assert [(name, port) for name, _command, port in plan] == [
        ("academic", 8001),
        ("scheduling", 8002),
        ("notification", 8003),
        ("gateway", 10000),
    ]
    assert all(command[command.index("--host") + 1] == "127.0.0.1" for _, command, _ in plan[:3])
    assert plan[3][1][plan[3][1].index("--host") + 1] == "0.0.0.0"
    assert all("--no-access-log" in command for _, command, _ in plan)


def test_proxy_headers_are_disabled_unless_trusted_ips_are_explicit():
    default_plan = deployment_plan(10000)
    gateway_command = default_plan[-1][1]
    assert "--no-proxy-headers" in gateway_command

    trusted = forwarded_allowlist("10.0.0.0/8,2001:db8::/32")
    trusted_plan = deployment_plan(10000, trusted)
    gateway_command = trusted_plan[-1][1]
    assert "--no-proxy-headers" not in gateway_command
    assert "--forwarded-allow-ips" in gateway_command
    assert gateway_command[gateway_command.index("--forwarded-allow-ips") + 1] == (
        "10.0.0.0/8,2001:db8::/32"
    )


@pytest.mark.parametrize(
    "value", ["*", "0.0.0.0/0", "::/0", "proxy.example.com", "10.0.0.1,not-an-ip"]
)
def test_proxy_header_opt_in_rejects_unbounded_or_unparseable_trust(value):
    with pytest.raises(ValueError):
        forwarded_allowlist(value)


def test_starts_all_internal_services_before_waiting_for_health_in_parallel():
    from threading import Barrier, Lock

    events = []
    event_lock = Lock()
    health_barrier = Barrier(3)

    class Process:
        def __init__(self, port):
            self.port = port

        def poll(self):
            return None

    def popen(command, *, env):
        port = int(command[command.index("--port") + 1])
        with event_lock:
            events.append(("spawn", port))
        return Process(port)

    class Response:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

    def opener(url, *, timeout):
        port = int(url.rsplit(":", 1)[1].split("/", 1)[0])
        with event_lock:
            events.append(("health", port))
            assert len([event for event in events if event[0] == "spawn"]) == 3
        health_barrier.wait(timeout=2)
        return Response()

    plan = deployment_plan(10000)
    children = start_internal_services(
        plan, {}, popen=popen, opener=opener, sleep=lambda _delay: None
    )

    assert [child.port for child in children] == [8001, 8002, 8003]
    assert {port for event, port in events if event == "health"} == {8001, 8002, 8003}


def test_a_dead_internal_service_stops_the_container_and_names_itself(capsys):
    import json

    from scripts.render_entrypoint import main

    class Process:
        def __init__(self, port):
            self.port, self.polls, self.stopped = port, 0, False

        def poll(self):
            self.polls += 1
            # Scheduling passes its health check, then is found killed by SIGKILL, which is
            # what the kernel's out-of-memory killer leaves behind.
            if self.port == 8002 and self.polls > 1:
                return -9
            return 0 if self.stopped else None

        def terminate(self):
            self.stopped = True

        def wait(self, timeout=None):
            return 0

    class Response:
        status = 200

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

    def popen(command, *, env):
        return Process(int(command[command.index("--port") + 1]))

    result = main(
        {"PORT": "10000"}, popen=popen, opener=lambda _url, *, timeout: Response(),
        sleep=lambda _delay: None,
    )
    assert result == -9
    [line] = [line for line in capsys.readouterr().err.splitlines() if line.strip()]
    report = json.loads(line)
    assert report["event"] == "internal_service_exited"
    assert report["service"] == "scheduling" and report["exit_code"] == -9
    assert report["reason_code"] == "possible_out_of_memory"


def test_exit_report_for_an_ordinary_failure_has_no_signal():
    import json

    from scripts.render_entrypoint import exit_report

    report = json.loads(exit_report("academic", 3))
    assert report == {
        "level": "ERROR", "logger": "render_entrypoint", "event": "internal_service_exited",
        "service": "academic", "exit_code": 3,
    }
