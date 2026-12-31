#!/usr/bin/env python3
"""Buat teka-teki baru dari permainan acak, diverifikasi Stockfish.
   pip install chess ; python3 tools/gen_puzzles.py > data/puzzles.json"""
import chess, chess.engine, json, random, shutil, sys

SF = shutil.which("stockfish") or "/usr/games/stockfish"
WANT = {"mate1": 24, "mate2": 24, "mate3": 10, "taktik": 22}
if len(sys.argv) > 1:
    random.seed(int(sys.argv[1]))
eng = chess.engine.SimpleEngine.popen_uci(SF)
got = {k: [] for k in WANT}
VAL = {1: 1, 2: 3, 3: 3, 4: 5, 5: 9, 6: 0}

def top2(b, depth):
    return eng.analyse(b, chess.engine.Limit(depth=depth), multipv=2, game=object())

def unique_mate(board, n):
    """Kembalikan garis solusi bila ada tepat satu langkah mat di setiap giliran."""
    b, line = board.copy(), []
    for k in range(n, 0, -1):
        info = top2(b, 14)
        s = info[0]["score"].relative
        if s.mate() != k:
            return None
        if len(info) > 1:
            m2 = info[1]["score"].relative.mate()
            if m2 is not None and 0 < m2 <= k:
                return None
        mv = info[0]["pv"][0]
        line.append(mv.uci()); b.push(mv)
        if k > 1:
            r = eng.analyse(b, chess.engine.Limit(depth=14), game=object())
            rep = r["pv"][0]; line.append(rep.uci()); b.push(rep)
    return line if b.is_checkmate() else None

def material(b, c):
    return sum(VAL[p.piece_type] * (1 if p.color == c else -1) for p in b.piece_map().values())

def tactic(board):
    info = top2(board, 13)
    if len(info) < 2: return None
    a, c = info[0]["score"].relative, info[1]["score"].relative
    if a.is_mate() or c.is_mate() or a.score() < 250 or c.score() > 60: return None
    pv = info[0]["pv"]
    if len(pv) < 4: return None
    b = board.copy()
    for m in pv[:3]: b.push(m)
    if material(b, board.turn) - material(board, board.turn) < 2: return None
    # hindari sekadar memakan balik bidak yang baru dimakan
    if board.is_capture(pv[0]) and board.move_stack and pv[0].to_square == board.peek().to_square: return None
    b = board.copy(); b.push(pv[0]); b.push(pv[1])
    n = top2(b, 13)
    if n[0]["pv"][0] != pv[2]: return None
    if len(n) > 1 and not n[1]["score"].relative.is_mate() and n[1]["score"].relative.score() > 150: return None
    return [m.uci() for m in pv[:3]]

seen, games = set(), 0
while any(len(got[k]) < WANT[k] for k in WANT) and games < 6000:
    games += 1
    b = chess.Board()
    while not b.is_game_over() and b.ply() < 100:
        if random.random() < 0.22:
            mv = random.choice(list(b.legal_moves))
        else:
            mv = eng.play(b, chess.engine.Limit(depth=random.randint(1, 4)), game=object()).move
        b.push(mv)
        if b.ply() < 14 or b.is_game_over() or b.board_fen() in seen: continue
        q = eng.analyse(b, chess.engine.Limit(depth=8), game=object())["score"].relative
        found = None
        if q.is_mate() and q.mate() in (1, 2, 3) and len(got[f"mate{q.mate()}"]) < WANT[f"mate{q.mate()}"]:
            line = unique_mate(b, q.mate())
            if line: found = (f"mate{q.mate()}", line)
        elif not q.is_mate() and q.score() > 250 and len(got["taktik"]) < WANT["taktik"]:
            line = tactic(b)
            if line: found = ("taktik", line)
        if found:
            kind, line = found
            seen.add(b.board_fen())
            got[kind].append((b.fen(), line))
            print(kind, {k: len(v) for k, v in got.items()}, file=sys.stderr, flush=True)
            break
eng.quit()
META = {"mate1": ("Mat dalam 1", 600), "mate2": ("Mat dalam 2", 1100), "mate3": ("Mat dalam 3", 1600), "taktik": ("Menang materi", 1300)}
out = []
for kind, items in got.items():
    name, rating = META[kind]
    for i, (fen, line) in enumerate(items, 1):
        out.append({"id": f"{kind}-{i}", "fen": fen, "moves": line, "theme": name,
                    "rating": rating + int(fen.split()[0].count("/") and (len(items) and i * 200 // len(items)))})
json.dump(out, sys.stdout, indent=0)
