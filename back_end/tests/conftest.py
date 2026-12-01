import os

# Tests drive the scheduler themselves; the built-in loop must not create notifications behind their back.
os.environ["SCHEDULER_INTERVAL_SECONDS"] = "0"
# Existing AI tests explicitly fake Gemini; local provider is tested in its own module.
os.environ["AI_PROVIDER"] = "gemini"
