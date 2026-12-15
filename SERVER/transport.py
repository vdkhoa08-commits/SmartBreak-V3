"""Transports between the laptop and the ESP32: USB Serial or Wi-Fi UDP.

Select with environment variable SB_TRANSPORT=serial (default) or SB_TRANSPORT=udp.
- serial: SB_PORT (default COM3), 115200 baud.
- udp:    laptop listens on SB_UDP_PORT (default 5005); commands are sent back to the
          address/port the ESP32 packets came from.
"""
import socket
import time

import serial

BAUD = 115200


class SerialTransport:
    def __init__(self, port):
        self.port = port
        self.ser = None
        self.name = f"Serial {port}"

    def open(self):
        self.ser = serial.Serial(self.port, BAUD, timeout=0.2, write_timeout=0.2)
        time.sleep(2)  # ESP32 auto-resets when the port opens
        self.ser.reset_input_buffer()

    def is_open(self):
        return self.ser is not None and self.ser.is_open

    def is_alive(self):
        return self.is_open()

    def readlines(self):
        line = self.ser.readline().decode("utf-8", errors="ignore").strip()
        return [line] if line else []

    def write(self, text):
        if self.is_open():
            self.ser.write((text + "\n").encode("utf-8"))

    def close(self):
        try:
            if self.ser:
                self.ser.close()
        finally:
            self.ser = None


class UdpTransport:
    def __init__(self, port):
        self.port = port
        self.sock = None
        self.peer = None
        self.last_rx = 0.0
        self._last_ping = 0.0
        self.name = f"UDP :{port}"

    def open(self):
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        except OSError:
            pass
        try:
            self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 65536)
        except OSError:
            pass
        self.sock.bind(("0.0.0.0", self.port))
        self.sock.settimeout(0.2)

    def is_open(self):
        return self.sock is not None

    def is_alive(self):
        return self.is_open() and (time.monotonic() - self.last_rx) < 8.0

    def readlines(self):
        try:
            data, addr = self.sock.recvfrom(4096)
        except socket.timeout:
            return []
        now = time.monotonic()
        is_new_peer = self.peer != addr
        self.peer = addr
        self.last_rx = now
        # Reply with a lightweight PING so ESP32 auto-discovers and retains the laptop's IP
        if is_new_peer or (now - self._last_ping) >= 1.5:
            self._last_ping = now
            try:
                self.sock.sendto(b"PING\n", addr)
            except OSError:
                pass
        text = data.decode("utf-8", errors="ignore")
        return [ln.strip() for ln in text.splitlines() if ln.strip()]

    def write(self, text):
        if self.sock and self.peer:
            self.sock.sendto((text + "\n").encode("utf-8"), self.peer)

    def close(self):
        try:
            if self.sock:
                self.sock.close()
        finally:
            self.sock = None


def make_transport(kind, serial_port, udp_port):
    if kind.lower() == "udp":
        return UdpTransport(udp_port)
    return SerialTransport(serial_port)
