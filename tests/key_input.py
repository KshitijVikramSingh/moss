"""Physical transitions for the US keys used by the guest acceptance tests."""
def transitions(char):
    if ord('a') <= (char | 32) <= ord('z') and char < 128:
        code = (char | 32) - ord('a') + 4
        shift = char < ord('a')
    elif ord('0') <= char <= ord('9'):
        code = 30 + (char - ord('1')) % 10
        shift = False
    else:
        code = {27: 41, 8: 42, 13: 40, 32: 44, 63: 56, 128: 82, 129: 81, 130: 80, 131: 79}[char]
        shift = char == 63
    pair = [code, code | 128]
    return [0x70, *pair, 0xf0] if shift else pair
