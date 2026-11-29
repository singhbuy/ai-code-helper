# Sample for testing "Add Comments": no docstrings yet.
import hashlib


def chunk(items, size):
    return [items[i:i + size] for i in range(0, len(items), size)]


def file_digest(path, algo="sha256", block=65536):
    h = hashlib.new(algo)
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(block), b""):
            h.update(b)
    return h.hexdigest()


class RateLimiter:
    def __init__(self, rate, per):
        self.rate = rate
        self.per = per
        self.allowance = rate
        self.last = None

    def allow(self, now):
        if self.last is None:
            self.last = now
        self.allowance += (now - self.last) * (self.rate / self.per)
        self.last = now
        self.allowance = min(self.allowance, self.rate)
        if self.allowance < 1:
            return False
        self.allowance -= 1
        return True
