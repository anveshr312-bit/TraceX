import os
import tempfile
from pathlib import Path
os.environ['DATABASE_URL'] = 'sqlite:///' + str(Path(tempfile.mkdtemp(prefix='tracex-tests-'))/'test.db').replace('\\','/')
os.environ['COOKIE_SECURE'] = 'false'
os.environ['TRACEX_DEV_AUTH_BYPASS'] = 'false'
os.environ['ALLOWED_ORIGINS'] = 'http://testserver'
