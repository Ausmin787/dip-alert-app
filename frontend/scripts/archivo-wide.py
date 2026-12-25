"""Cut the wide style of Archivo used for figures and headings into its own files.

Width is an axis in the original, but WebKit builds exist that space the letters for it
without widening them. A file whose only width is the wide one works everywhere, and is
smaller. Archivo is OFL 1.1 with no reserved name; its licence sits beside the output.

    pip install fonttools brotli
    python scripts/archivo-wide.py        (run from frontend/)
"""
from pathlib import Path
from shutil import copyfile

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

PACKAGE = Path("node_modules/@fontsource-variable/archivo")
OUT = Path("src/fonts")
WIDTH = 119

# The rupee sign lives in the latin-ext file, and is all this app needs from it.
for source, name, unicodes in (("latin", "latin", None), ("latin-ext", "rupee", [0x20B9])):
    font = TTFont(PACKAGE / f"files/archivo-{source}-wdth-normal.woff2")
    options = Options()
    options.layout_features = ["kern", "tnum", "ccmp", "locl", "mark"]
    subsetter = Subsetter(options)
    # U+FEFF is an empty glyph with no variation data, which the instancer trips over.
    subsetter.populate(unicodes=unicodes or [u for u in font.getBestCmap() if u != 0xFEFF])
    subsetter.subset(font)
    font = instantiateVariableFont(font, {"wdth": WIDTH, "wght": (600, 900)})
    font.flavor = "woff2"
    font.save(OUT / f"archivo-wide-{name}.woff2")
copyfile(PACKAGE / "LICENSE", OUT / "ARCHIVO-LICENSE.txt")
