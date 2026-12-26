"""Legt kurze Töne als Test-Hörspiele an, benannt wie echte Sammlungen."""
import pathlib, subprocess, sys

root = pathlib.Path(sys.argv[1])
def album(folder, artist, name, year, tracks, seconds=40, disc=False):
    path = root / folder
    path.mkdir(parents=True, exist_ok=True)
    for i in range(1, tracks + 1):
        where = path / f"CD{i}" if disc else path
        where.mkdir(exist_ok=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency={200 + 40 * i}:duration={seconds}", "-b:a", "64k",
            "-metadata", f"title=Kapitel {i}", "-metadata", f"artist={artist}", "-metadata", f"album_artist={artist}", "-metadata", f"album={name}",
            "-metadata", f"date={year}", "-metadata", f"track={1 if disc else i}", "-metadata", f"disc={i if disc else 1}", str(where / f"{i:02d} Kapitel {i}.mp3")], check=True)

H, K = "hoerspiele/Krimikiste/", "Krimikiste"
album(H + "Krimikiste 2_ Der leise Dieb", K, "Krimikiste 2: Der leise Dieb", 2010, 3)
album(H + "Krimikiste 10_ Das alte Boot", K, "10/Das alte Boot", 1999, 3)
album(H + "Krimikiste 1_ Die rote Lampe", K, "Krimikiste 1: Die rote Lampe", 2015, 3)
album(H + "Krimikiste 11_ Zwei Uhren", K, "Folge 11: Zwei Uhren", 2001, 2, disc=True)
album(H + "Krimikiste - Folge 000 - Adventskalender", K, "Adventskalender", 2005, 2)
album("musik/Testband/Lieder", "Testband", "Lieder", 2012, 2)
album("musik/Testband/Alte Lieder", "Testband", "Alte Lieder", 2002, 2)
