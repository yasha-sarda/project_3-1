import os
from dotenv import load_dotenv

load_dotenv()

class Config:
    # --- Flask Settings ---
    SECRET_KEY = os.environ.get('SECRET_KEY', 'dev-secret-key')
    SQLALCHEMY_DATABASE_URI = os.environ.get('DATABASE_URL', 'postgresql://app_user:FlaskProjectPwd123@localhost/accessible_db')
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    
    # --- API Keys ---
    GEMINI_API_KEY = os.environ.get('GEMINI_API_KEY', '')
    LLM_MODEL_NAME = 'gemini-2.5-flash'